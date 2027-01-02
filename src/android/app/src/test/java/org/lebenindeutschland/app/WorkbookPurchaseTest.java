package org.lebenindeutschland.app;

import static com.android.billingclient.api.Purchase.PurchaseState.PENDING;
import static com.android.billingclient.api.Purchase.PurchaseState.PURCHASED;
import static com.android.billingclient.api.Purchase.PurchaseState.UNSPECIFIED_STATE;
import static org.junit.Assert.*;

import java.util.List;
import org.junit.Test;

public class WorkbookPurchaseTest {
    private static final List<String> WORKBOOK = List.of("workbook_v1");

    @Test
    public void tipsAndMixedTokensNeverProduceProofOrAcknowledgement() {
        WorkbookPurchase owned = new WorkbookPurchase();
        assertEquals("missing", owned.state());
        for (List<String> products : List.of(
            List.<String>of(), List.of("tip_small"), List.of("tip_medium"), List.of("tip_large"),
            List.of("workbook_v1", "tip_large"), List.of("tip_small", "workbook_v1"), List.of("workbook_v2")
        )) {
            owned.consider(products, PURCHASED, "other", true);
            assertEquals("missing", owned.state());
            assertNull(owned.proof());
            assertFalse(owned.matches("other"));
            assertFalse(owned.acknowledged());
        }
    }

    @Test
    public void pendingOnlyResolvesWithProofOncePlayReportsPaid() {
        WorkbookPurchase owned = new WorkbookPurchase();
        owned.consider(WORKBOOK, PENDING, "delayed", false);
        assertEquals("pending", owned.state());
        assertNull(owned.proof());
        assertFalse(owned.matches("delayed"));
        owned.consider(WORKBOOK, PURCHASED, "delayed", false);
        owned.consider(List.of("tip_small"), PURCHASED, "tip", true);
        owned.consider(WORKBOOK, PENDING, "another", false);
        assertEquals("purchased", owned.state());
        assertEquals("delayed", owned.proof());
        assertTrue(owned.matches("delayed"));
        assertFalse(owned.matches("tip"));
        assertFalse(owned.acknowledged());
    }

    @Test
    public void restoreOfAcknowledgedWorkbookReturnsProofAndRequiresExactMatch() {
        WorkbookPurchase restored = new WorkbookPurchase();
        restored.consider(WORKBOOK, PURCHASED, "paid", true);
        assertEquals("purchased", restored.state());
        assertEquals("paid", restored.proof());
        assertTrue(restored.matches("paid"));
        assertTrue(restored.acknowledged());
        assertFalse(restored.matches(null));
        assertFalse(restored.matches("different"));
    }

    @Test
    public void invalidPaymentDoesNotLookLikeEitherMissingOrPurchased() {
        WorkbookPurchase owned = new WorkbookPurchase();
        owned.consider(WORKBOOK, UNSPECIFIED_STATE, "unconfirmed", true);
        assertEquals("failed", owned.state());
        assertFalse(owned.matches("unconfirmed"));
        for (String token : new String[] {null, "", " "}) {
            owned.consider(WORKBOOK, PURCHASED, token, true);
            assertEquals("failed", owned.state());
            assertFalse(owned.matches(token));
            assertFalse(owned.acknowledged());
            assertNull(owned.proof());
        }
    }
}
