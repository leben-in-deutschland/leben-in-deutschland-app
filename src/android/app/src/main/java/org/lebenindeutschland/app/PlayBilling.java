package org.lebenindeutschland.app;

import android.app.Activity;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;

/** One Play connection and one open payment sheet per activity. Each plugin checks its own products. */
final class PlayBilling implements PurchasesUpdatedListener {
    private final Activity activity;
    final BillingClient client;
    private final List<Consumer<BillingResult>> waiting = new ArrayList<>();
    @Nullable private PurchasesUpdatedListener active;

    PlayBilling(Activity activity) {
        this.activity = activity;
        client = BillingClient.newBuilder(activity)
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    // Capacitor methods run on a worker. Serialize connection setup and sheet ownership on the UI thread.
    void connect(Consumer<BillingResult> callback) {
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) {
                callback.accept(result(BillingResponseCode.SERVICE_DISCONNECTED));
                return;
            }
            if (client.isReady()) {
                callback.accept(result(BillingResponseCode.OK));
                return;
            }
            waiting.add(callback);
            if (waiting.size() != 1) {
                return;
            }
            client.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(@NonNull BillingResult result) {
                    List<Consumer<BillingResult>> callbacks = new ArrayList<>(waiting);
                    waiting.clear();
                    for (Consumer<BillingResult> next : callbacks) {
                        next.accept(result);
                    }
                }

                @Override
                public void onBillingServiceDisconnected() {
                    // Automatic reconnection is enabled. The next operation retries.
                }
            });
        });
    }

    void launch(ProductDetails product, @Nullable ProductDetails.OneTimePurchaseOfferDetails offer, PurchasesUpdatedListener callback) {
        activity.runOnUiThread(() -> {
            if (active != null || activity.isFinishing() || activity.isDestroyed()) {
                callback.onPurchasesUpdated(result(BillingResponseCode.ERROR), null);
                return;
            }
            BillingFlowParams.ProductDetailsParams.Builder item = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product);
            if (offer != null && offer.getOfferToken() != null) {
                item.setOfferToken(offer.getOfferToken());
            }
            BillingFlowParams params = BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(item.build())).build();
            active = callback;
            BillingResult launch;
            try {
                launch = client.launchBillingFlow(activity, params);
            } catch (RuntimeException unavailable) {
                launch = result(BillingResponseCode.BILLING_UNAVAILABLE);
            }
            if (launch.getResponseCode() != BillingResponseCode.OK && active == callback) {
                onPurchasesUpdated(launch, null);
            }
        });
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult result, @Nullable List<Purchase> purchases) {
        PurchasesUpdatedListener callback = active;
        active = null;
        // Pending payments can complete with no sheet open. The matching plugin queries these on recovery.
        if (callback != null) {
            callback.onPurchasesUpdated(result, purchases);
        }
    }

    private static BillingResult result(int code) {
        return BillingResult.newBuilder().setResponseCode(code).build();
    }

    void close() {
        active = null;
        waiting.clear();
        client.endConnection();
    }
}
