import Capacitor
import Foundation
import StoreKit
import UIKit

/// This non-consumable has its own delivery lifecycle. Unlike a tip, it must
/// remain unfinished until the app has saved the server-verified workbook.
@objc(WorkbookStorePlugin)
public class WorkbookStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WorkbookStorePlugin"
    public let jsName = "WorkbookStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProduct", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "current", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "savePdf", returnType: CAPPluginReturnPromise),
    ]

    private static let productID = "workbook_v1"
    @MainActor private var storeSheetOpen = false
    @MainActor private var export: (call: CAPPluginCall, file: URL)?

    private static func product() async throws -> Product? {
        guard AppStore.canMakePayments else { return nil }
        return try await Product.products(for: [productID]).first {
            $0.id == productID && $0.type == .nonConsumable
        }
    }

    @objc func getProduct(_ call: CAPPluginCall) {
        Task {
            guard let product = try? await Self.product() else {
                call.resolve(["available": false])
                return
            }
            call.resolve(["available": true, "price": product.displayPrice])
        }
    }

    private enum Entitlement {
        case owned(StoreKit.Transaction, proof: String)
        case missing
        case failed

        var result: JSObject {
            switch self {
            case .owned(_, let proof): return ["state": "purchased", "proof": proof]
            case .missing: return ["state": "missing"]
            case .failed: return ["state": "failed"]
            }
        }
    }

    private static func check(_ result: VerificationResult<StoreKit.Transaction>) -> Entitlement {
        guard case .verified(let transaction) = result,
              transaction.productID == productID, transaction.productType == .nonConsumable else {
            return .failed
        }
        guard transaction.revocationDate == nil else { return .missing }
        return .owned(transaction, proof: result.jwsRepresentation)
    }

    /// A local StoreKit read also finds Ask to Buy approvals and interrupted
    /// deliveries on the next foreground check. Never prompt for a store login here.
    private static func entitlement() async -> Entitlement {
        for await result in StoreKit.Transaction.currentEntitlements {
            // Use the ID only to skip unrelated products, never as proof.
            if result.unsafePayloadValue.productID == productID {
                return check(result)
            }
        }
        return .missing
    }

    @objc func current(_ call: CAPPluginCall) {
        Task { call.resolve(await Self.entitlement().result) }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !storeSheetOpen, export == nil else { return call.resolve(["state": "failed"]) }
            storeSheetOpen = true
            defer { storeSheetOpen = false }
            let existing = await Self.entitlement()
            guard case .missing = existing else { return call.resolve(existing.result) }
            do {
                guard let product = try await Self.product() else {
                    return call.resolve(["state": "unavailable"])
                }
                switch try await product.purchase() {
                case .success(let result): call.resolve(Self.check(result).result)
                case .pending: call.resolve(["state": "pending"])
                case .userCancelled: call.resolve(["state": "cancelled"])
                @unknown default: call.resolve(["state": "failed"])
                }
            } catch StoreKitError.userCancelled {
                call.resolve(["state": "cancelled"])
            } catch {
                call.resolve(["state": "failed"])
            }
        }
    }

    /// The explicit Restore button is the only place allowed to trigger sync.
    @objc func restore(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !storeSheetOpen, export == nil else { return call.resolve(["state": "failed"]) }
            storeSheetOpen = true
            defer { storeSheetOpen = false }
            do {
                try await AppStore.sync()
                call.resolve(await Self.entitlement().result)
            } catch StoreKitError.userCancelled {
                call.resolve(["state": "cancelled"])
            } catch {
                call.resolve(["state": "failed"])
            }
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        Task {
            guard let proof = call.getString("proof"),
                  case .owned(let transaction, let verifiedProof) = await Self.entitlement(),
                  proof == verifiedProof else {
                return call.resolve(["ok": false])
            }
            await transaction.finish()
            call.resolve(["ok": true])
        }
    }

    @objc func savePdf(_ call: CAPPluginCall) {
        // Decode and stage outside the main thread. The picker exports a copy;
        // keep our protected temporary file only while the picker needs it.
        Task {
            let limit = 32 * 1024 * 1024
            guard let base64 = call.getString("base64"), base64.utf8.count <= ((limit + 2) / 3) * 4,
                  let pdf = Data(base64Encoded: base64), pdf.count <= limit, pdf.starts(with: "%PDF-".utf8) else {
                return call.resolve(["ok": false])
            }
            let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            let file = directory.appendingPathComponent("deutsch-fuer-den-test.pdf")
            do {
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
                try pdf.write(to: file, options: [.atomic, .completeFileProtection])
                await presentExport(file, call: call)
            } catch {
                try? FileManager.default.removeItem(at: directory)
                call.resolve(["ok": false])
            }
        }
    }

    @MainActor private func presentExport(_ file: URL, call: CAPPluginCall) {
        guard export == nil, !storeSheetOpen, let controller = bridge?.viewController,
              controller.viewIfLoaded?.window != nil, controller.presentedViewController == nil else {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
            return call.resolve(["ok": false])
        }
        let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
        picker.delegate = self
        picker.modalPresentationStyle = .fullScreen
        export = (call, file)
        controller.present(picker, animated: true)
    }
}

extension WorkbookStorePlugin: UIDocumentPickerDelegate {
    @MainActor public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        completeExport(!urls.isEmpty)
    }

    @MainActor public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        completeExport(false)
    }

    @MainActor private func completeExport(_ ok: Bool) {
        guard let pending = export else { return }
        export = nil
        try? FileManager.default.removeItem(at: pending.file.deletingLastPathComponent())
        pending.call.resolve(["ok": ok])
    }
}
