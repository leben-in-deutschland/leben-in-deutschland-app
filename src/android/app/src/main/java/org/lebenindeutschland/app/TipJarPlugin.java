package org.lebenindeutschland.app;

import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONException;

/**
 * Tip jar on Google Play Billing. It does three things: list the tip
 * products, buy one and consume it right away so it can be bought again, and
 * consume tips that were paid for but never consumed (for example after a
 * crash between payment and consumption).
 *
 * A tip counts as given when it is consumed. The JavaScript side therefore
 * counts "purchased" outcomes and the number returned by recoverPurchases,
 * and nothing else.
 */
@CapacitorPlugin(name = "TipJar")
public class TipJarPlugin extends Plugin {

    private static final String TAG = "TipJar";
    private static final List<String> TIP_IDS = Collections.unmodifiableList(
        Arrays.asList("tip_small", "tip_medium", "tip_large")
    );

    private interface DetailsCallback {
        void onDetails(@NonNull BillingResult result, @NonNull List<ProductDetails> details);
    }

    private interface CountCallback {
        void onCount(int count);
    }

    private PlayBilling billing;
    private BillingClient client;

    @Override
    public void load() {
        billing = ((MainActivity) getActivity()).billing();
        client = billing.client;
    }

    /** Lists the given tips in the requested order; missing products are left out. */
    @PluginMethod
    public void getProducts(PluginCall call) {
        List<String> ids = stringList(call.getArray("ids"));
        if (ids.isEmpty()) {
            call.reject("ids must be a non-empty array");
            return;
        }
        ids.retainAll(TIP_IDS);
        if (ids.isEmpty()) {
            call.resolve(productsResult(false, Collections.emptyList()));
            return;
        }
        billing.connect(connection -> {
            if (connection.getResponseCode() != BillingResponseCode.OK) {
                call.resolve(productsResult(false, Collections.emptyList()));
                return;
            }
            queryDetails(ids, (result, details) -> call.resolve(productsResult(result.getResponseCode() == BillingResponseCode.OK, details)));
        });
    }

    /** Opens the Google Play purchase sheet for one product and consumes the purchase. */
    @PluginMethod
    public void purchase(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.isEmpty()) {
            call.reject("id must be provided");
            return;
        }
        if (!TIP_IDS.contains(id)) {
            call.resolve(outcome("unavailable", null));
            return;
        }
        billing.connect(connection -> {
            if (connection.getResponseCode() != BillingResponseCode.OK) {
                call.resolve(outcome("unavailable", connection.getDebugMessage()));
                return;
            }
            queryDetails(Collections.singletonList(id), (result, details) -> {
                if (result.getResponseCode() != BillingResponseCode.OK || details.isEmpty()) {
                    call.resolve(outcome("unavailable", "Product not found: " + id));
                    return;
                }
                ProductDetails product = details.get(0);
                billing.launch(product, firstOffer(product), (update, purchases) -> onPurchase(call, update, purchases));
            });
        });
    }

    /** Consumes tips that were paid for but never consumed and reports how many. */
    @PluginMethod
    public void recoverPurchases(PluginCall call) {
        billing.connect(connection -> {
            if (connection.getResponseCode() != BillingResponseCode.OK) {
                call.resolve(countResult(0));
                return;
            }
            recover(null, count -> call.resolve(countResult(count)));
        });
    }

    private void onPurchase(PluginCall call, BillingResult result, @Nullable List<Purchase> purchases) {
        int code = result.getResponseCode();
        Log.i(TAG, "purchase update: code " + code);

        if (code == BillingResponseCode.OK && purchases != null && !purchases.isEmpty()) {
            settle(purchases, call);
        } else if (code == BillingResponseCode.USER_CANCELED) {
            call.resolve(outcome("cancelled", null));
        } else if (code == BillingResponseCode.ITEM_ALREADY_OWNED) {
            // An earlier tip was never consumed; consuming it now is the honest outcome.
            recover(call.getString("id"), count -> call.resolve(outcome(count > 0 ? "purchased" : "failed", result.getDebugMessage())));
        } else {
            call.resolve(outcome("failed", result.getDebugMessage()));
        }
    }

    /** Play consumes a whole token, never one item in a bundle. Only a single known tip is safe. */
    private static boolean isTip(Purchase purchase, @Nullable String expectedId) {
        List<String> ids = purchase.getProducts();
        return ids.size() == 1 && TIP_IDS.contains(ids.get(0)) && (expectedId == null || expectedId.equals(ids.get(0)));
    }

    private void settle(List<Purchase> purchases, PluginCall call) {
        String id = call.getString("id");
        boolean matchingPayment = purchases.stream().anyMatch(purchase ->
            isTip(purchase, id) && (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED ||
                purchase.getPurchaseState() == Purchase.PurchaseState.PENDING)
        );
        if (!matchingPayment) {
            call.resolve(outcome("failed", null));
            return;
        }
        consumePaidTips(purchases, id, consumed -> {
            // Pending payment or paid but not consumed yet: recoverPurchases will finish it later.
            call.resolve(outcome(consumed > 0 ? "purchased" : "pending", null));
        });
    }

    private void recover(@Nullable String expectedId, CountCallback callback) {
        QueryPurchasesParams params = QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build();
        client.queryPurchasesAsync(params, (result, purchases) -> {
            if (result.getResponseCode() != BillingResponseCode.OK || purchases == null) {
                callback.onCount(0);
                return;
            }
            consumePaidTips(purchases, expectedId, callback);
        });
    }

    private void consumePaidTips(List<Purchase> purchases, @Nullable String expectedId, CountCallback callback) {
        List<Purchase> paid = new ArrayList<>();
        for (Purchase purchase : purchases) {
            if (isTip(purchase, expectedId) && purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                paid.add(purchase);
            }
        }
        if (paid.isEmpty()) {
            callback.onCount(0);
            return;
        }
        AtomicInteger remaining = new AtomicInteger(paid.size());
        AtomicInteger consumed = new AtomicInteger(0);
        for (Purchase purchase : paid) {
            ConsumeParams params = ConsumeParams.newBuilder().setPurchaseToken(purchase.getPurchaseToken()).build();
            client.consumeAsync(params, (result, token) -> {
                if (result.getResponseCode() == BillingResponseCode.OK) {
                    consumed.incrementAndGet();
                } else {
                    Log.w(TAG, "consume failed: code " + result.getResponseCode());
                }
                if (remaining.decrementAndGet() == 0) {
                    callback.onCount(consumed.get());
                }
            });
        }
    }

    private void queryDetails(List<String> ids, DetailsCallback callback) {
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (String id : ids) {
            products.add(QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(ProductType.INAPP).build());
        }
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(products).build();
        client.queryProductDetailsAsync(params, (result, queryResult) -> {
            List<ProductDetails> found = queryResult.getProductDetailsList();
            Log.i(TAG, "products: code " + result.getResponseCode() + ", " + found.size() + " found, " + queryResult.getUnfetchedProductList().size() + " unfetched");
            List<ProductDetails> ordered = new ArrayList<>();
            for (String id : ids) {
                for (ProductDetails details : found) {
                    if (id.equals(details.getProductId()) && ProductType.INAPP.equals(details.getProductType())) {
                        ordered.add(details);
                    }
                }
            }
            callback.onDetails(result, ordered);
        });
    }

    @Nullable
    private static ProductDetails.OneTimePurchaseOfferDetails firstOffer(ProductDetails product) {
        List<ProductDetails.OneTimePurchaseOfferDetails> offers = product.getOneTimePurchaseOfferDetailsList();
        if (offers != null && !offers.isEmpty()) {
            return offers.get(0);
        }
        return product.getOneTimePurchaseOfferDetails();
    }

    private static JSObject productsResult(boolean available, List<ProductDetails> details) {
        JSArray products = new JSArray();
        for (ProductDetails item : details) {
            ProductDetails.OneTimePurchaseOfferDetails offer = firstOffer(item);
            if (offer == null) {
                continue;
            }
            JSObject product = new JSObject();
            product.put("id", item.getProductId());
            product.put("name", item.getName());
            product.put("price", offer.getFormattedPrice());
            product.put("currency", offer.getPriceCurrencyCode());
            products.put(product);
        }
        JSObject result = new JSObject();
        result.put("available", available);
        result.put("products", products);
        return result;
    }

    private static JSObject outcome(String state, @Nullable String message) {
        JSObject result = new JSObject();
        result.put("state", state);
        if (message != null && !message.isEmpty()) {
            result.put("message", message);
        }
        return result;
    }

    private static JSObject countResult(int count) {
        JSObject result = new JSObject();
        result.put("consumed", count);
        return result;
    }

    private static List<String> stringList(@Nullable JSArray array) {
        List<String> values = new ArrayList<>();
        if (array == null) {
            return values;
        }
        for (int i = 0; i < array.length(); i++) {
            try {
                values.add(array.getString(i));
            } catch (JSONException ignored) {
                // Skip entries that are not strings.
            }
        }
        return values;
    }
}
