package org.lebenindeutschland.app;

import android.content.ContentResolver;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.Nullable;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.ProductDetails.OneTimePurchaseOfferDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.function.Consumer;

/** Non-consumable Play workbook. No account, alternate checkout or content delivery in this plugin. */
@CapacitorPlugin(name = "WorkbookStore")
public class WorkbookStorePlugin extends Plugin {
    private PlayBilling billing;
    private ActivityResultLauncher<String> createPdf;
    private PluginCall exportCall;
    private byte[] exportBytes;

    @Override
    public void load() {
        billing = ((MainActivity) getActivity()).billing();
        createPdf = bridge.registerForActivityResult(new ActivityResultContracts.CreateDocument("application/pdf"), this::writePdf);
    }

    @PluginMethod
    public void getProduct(PluginCall call) {
        queryProduct((product, offer) -> {
            JSObject result = new JSObject().put("available", offer != null);
            if (offer != null) {
                result.put("price", offer.getFormattedPrice());
            }
            call.resolve(result);
        });
    }

    private void queryProduct(BiConsumer<ProductDetails, OneTimePurchaseOfferDetails> callback) {
        billing.connect(connection -> {
            if (connection.getResponseCode() != BillingResponseCode.OK) {
                callback.accept(null, null);
                return;
            }
            QueryProductDetailsParams.Product item = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(WorkbookPurchase.ID).setProductType(ProductType.INAPP).build();
            QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(item)).build();
            billing.client.queryProductDetailsAsync(params, (result, details) -> {
                if (result.getResponseCode() != BillingResponseCode.OK) {
                    callback.accept(null, null);
                    return;
                }
                for (ProductDetails product : details.getProductDetailsList()) {
                    if (WorkbookPurchase.ID.equals(product.getProductId()) && ProductType.INAPP.equals(product.getProductType())) {
                        callback.accept(product, permanentOffer(product));
                        return;
                    }
                }
                callback.accept(null, null);
            });
        });
    }

    @Nullable
    private static OneTimePurchaseOfferDetails permanentOffer(ProductDetails product) {
        List<OneTimePurchaseOfferDetails> offers = product.getOneTimePurchaseOfferDetailsList();
        if (offers == null || offers.isEmpty()) {
            offers = Collections.singletonList(product.getOneTimePurchaseOfferDetails());
        }
        for (OneTimePurchaseOfferDetails offer : offers) {
            if (offer != null && offer.getRentalDetails() == null && offer.getPreorderDetails() == null && !offer.getFormattedPrice().isEmpty()) {
                return offer;
            }
        }
        return null;
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        queryProduct((product, offer) -> {
            if (offer == null) {
                call.resolve(state("unavailable"));
                return;
            }
            billing.launch(product, offer, (result, purchases) -> {
                switch (result.getResponseCode()) {
                    case BillingResponseCode.OK:
                        resolveOwnership(call, snapshot(purchases), true);
                        break;
                    case BillingResponseCode.ITEM_ALREADY_OWNED:
                        current(call);
                        break;
                    case BillingResponseCode.USER_CANCELED:
                        call.resolve(state("cancelled"));
                        break;
                    case BillingResponseCode.SERVICE_DISCONNECTED:
                    case BillingResponseCode.SERVICE_UNAVAILABLE:
                    case BillingResponseCode.NETWORK_ERROR:
                    case BillingResponseCode.BILLING_UNAVAILABLE:
                    case BillingResponseCode.ITEM_UNAVAILABLE:
                        call.resolve(state("unavailable"));
                        break;
                    default:
                        call.resolve(state("failed"));
                }
            });
        });
    }

    @PluginMethod
    public void restore(PluginCall call) {
        current(call);
    }

    @PluginMethod
    public void current(PluginCall call) {
        queryOwned(owned -> resolveOwnership(call, owned, false));
    }

    // Never report an outage as an authoritative absence. Restore is independent of new sale availability.
    private void queryOwned(Consumer<WorkbookPurchase> callback) {
        billing.connect(connection -> {
            if (connection.getResponseCode() != BillingResponseCode.OK) {
                callback.accept(null);
                return;
            }
            QueryPurchasesParams params = QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build();
            billing.client.queryPurchasesAsync(params, (result, purchases) ->
                callback.accept(result.getResponseCode() == BillingResponseCode.OK ? snapshot(purchases) : null)
            );
        });
    }

    @Nullable
    private static WorkbookPurchase snapshot(@Nullable List<Purchase> purchases) {
        if (purchases == null) {
            return null;
        }
        WorkbookPurchase owned = new WorkbookPurchase();
        for (Purchase purchase : purchases) {
            owned.consider(purchase);
        }
        return owned;
    }

    private static void resolveOwnership(PluginCall call, @Nullable WorkbookPurchase owned, boolean fromSheet) {
        if (owned == null) {
            call.resolve(state("unavailable"));
            return;
        }
        JSObject result = state(fromSheet && owned.state().equals("missing") ? "failed" : owned.state());
        if (owned.proof() != null) {
            result.put("proof", owned.proof());
        }
        call.resolve(result);
    }

    /** Called by the app only after verified content has been saved. Re-check ownership even for retries. */
    @PluginMethod
    public void finish(PluginCall call) {
        String proof = call.getString("proof");
        if (proof == null || proof.isEmpty()) {
            call.resolve(ok(false));
            return;
        }
        queryOwned(owned -> {
            if (owned == null || !owned.matches(proof)) {
                call.resolve(ok(false));
            } else if (owned.acknowledged()) {
                call.resolve(ok(true));
            } else {
                AcknowledgePurchaseParams params = AcknowledgePurchaseParams.newBuilder().setPurchaseToken(proof).build();
                billing.client.acknowledgePurchase(params, result -> call.resolve(ok(result.getResponseCode() == BillingResponseCode.OK)));
            }
        });
    }

    @PluginMethod
    public void savePdf(PluginCall call) {
        String base64 = call.getString("base64");
        call.getData().remove("base64"); // Never retain the encoded workbook in a saved activity state.
        final int maxBytes = 32 * 1024 * 1024;
        if (base64 == null || base64.length() > ((maxBytes + 2) / 3) * 4) {
            call.resolve(ok(false));
            return;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException invalid) {
            call.resolve(ok(false));
            return;
        }
        if (bytes.length > maxBytes || bytes.length < 5 || bytes[0] != '%' || bytes[1] != 'P' || bytes[2] != 'D' || bytes[3] != 'F' || bytes[4] != '-') {
            call.resolve(ok(false));
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (exportCall != null) {
                call.resolve(ok(false));
                return;
            }
            exportCall = call;
            exportBytes = bytes;
            try {
                createPdf.launch("deutsch-fuer-den-test.pdf");
            } catch (RuntimeException unavailable) {
                writePdf(null);
            }
        });
    }

    private void writePdf(@Nullable Uri destination) {
        PluginCall call = exportCall;
        byte[] bytes = exportBytes;
        exportCall = null;
        exportBytes = null;
        if (call == null) {
            return; // The process was recreated while the system picker was open.
        }
        if (destination == null || !ContentResolver.SCHEME_CONTENT.equals(destination.getScheme())) {
            call.resolve(ok(false));
            return;
        }
        execute(() -> {
            try (OutputStream stream = getContext().getContentResolver().openOutputStream(destination, "wt")) {
                if (stream == null) {
                    call.resolve(ok(false));
                    return;
                }
                stream.write(bytes);
            } catch (IOException | RuntimeException failure) {
                call.resolve(ok(false));
                return;
            }
            call.resolve(ok(true));
        });
    }

    private static JSObject state(String value) {
        return new JSObject().put("state", value);
    }

    private static JSObject ok(boolean value) {
        return new JSObject().put("ok", value);
    }
}
