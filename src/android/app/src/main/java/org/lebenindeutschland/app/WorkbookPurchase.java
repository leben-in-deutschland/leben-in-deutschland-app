package org.lebenindeutschland.app;

import com.android.billingclient.api.Purchase;
import java.util.List;

/** A Play ownership snapshot, not an entitlement. Only the delivery service verifies the proof. */
final class WorkbookPurchase {
    static final String ID = "workbook_v1";
    private String state = "missing";
    private String proof;
    private boolean acknowledged;

    void consider(Purchase purchase) {
        consider(purchase.getProducts(), purchase.getPurchaseState(), purchase.getPurchaseToken(), purchase.isAcknowledged());
    }

    // A token covers every product on its purchase. Do not accept bundles, tips or pending tokens.
    void consider(List<String> ids, int status, String token, boolean acknowledged) {
        if (proof != null || ids.size() != 1 || !ID.equals(ids.get(0))) {
            return;
        }
        if (status == Purchase.PurchaseState.PURCHASED && token != null && !token.trim().isEmpty()) {
            state = "purchased";
            proof = token;
            this.acknowledged = acknowledged;
        } else if (status == Purchase.PurchaseState.PENDING) {
            state = "pending";
        } else if (state.equals("missing")) {
            state = "failed";
        }
    }

    String state() {
        return state;
    }

    String proof() {
        return proof;
    }

    boolean matches(String deliveredProof) {
        return proof != null && proof.equals(deliveredProof);
    }

    boolean acknowledged() {
        return acknowledged;
    }
}
