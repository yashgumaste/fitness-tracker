package com.yashgumaste.fitnesstracker

import android.content.Intent
import android.net.Uri
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Pro (Google Play build only): the monthly plan, bought through Google Play. The price, the billing period and the free
 * trial are whatever Play Console says (subscription "pro"), never written in the app. The AI server decides who has
 * Pro: the page sends it the purchase token, and it asks Google. Here a purchase is only acknowledged (Google gives
 * the money back after 3 days otherwise) and handed to the page.
 */
@CapacitorPlugin(name = "Billing")
class BillingPlugin : Plugin() {
    private var client: BillingClient? = null
    private var details: ProductDetails? = null
    private var buying: PluginCall? = null

    private fun make(): BillingClient = client ?: BillingClient.newBuilder(context)
        .setListener { result, purchases -> onPurchases(result, purchases) }
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
        .enableAutoServiceReconnection()
        .build().also { client = it }

    /** Runs once Google Play answers; otherwise the call gets the reason */
    private fun ready(call: PluginCall, then: (BillingClient) -> Unit) {
        val c = make()
        if (c.isReady) { then(c); return }
        var answered = false
        c.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) {
                if (answered) return
                answered = true
                if (result.responseCode == BillingResponseCode.OK) then(c) else fail(call, result)
            }
            override fun onBillingServiceDisconnected() {}   // it reconnects by itself at the next request
        })
    }

    private fun fail(call: PluginCall, r: BillingResult) = call.reject(
        when (r.responseCode) {
            BillingResponseCode.USER_CANCELED -> "Cancelled"
            BillingResponseCode.NETWORK_ERROR, BillingResponseCode.SERVICE_UNAVAILABLE, BillingResponseCode.SERVICE_DISCONNECTED -> "Couldn’t reach Google Play. Check your internet and try again"
            BillingResponseCode.BILLING_UNAVAILABLE -> "Google Play can’t take payments on this phone. Check that you’re signed in to the Play Store"
            BillingResponseCode.ITEM_UNAVAILABLE -> "Pro isn’t on sale in Google Play yet"
            BillingResponseCode.ITEM_ALREADY_OWNED -> "You already have Pro. Tap Restore Pro"
            else -> "Google Play said: ${r.debugMessage.ifBlank { "error ${r.responseCode}" }}"
        }, r.responseCode.toString())

    private fun load(call: PluginCall, then: (BillingClient, ProductDetails) -> Unit) = ready(call) { c ->
        val ask = QueryProductDetailsParams.newBuilder().setProductList(listOf(
            QueryProductDetailsParams.Product.newBuilder().setProductId(PRO).setProductType(BillingClient.ProductType.SUBS).build())).build()
        c.queryProductDetailsAsync(ask) { r, found ->
            val d = found.productDetailsList.firstOrNull()
            if (r.responseCode != BillingResponseCode.OK) fail(call, r)
            else if (d == null) call.reject("Pro isn’t on sale in Google Play yet", BillingResponseCode.ITEM_UNAVAILABLE.toString())
            else { details = d; then(c, d) }
        }
    }

    /** The offer to use: the one with a free trial if Google gives this person one, else the plain monthly plan */
    private fun offer(d: ProductDetails) = d.subscriptionOfferDetails.orEmpty().filter { it.basePlanId == PLAN }
        .let { all -> all.firstOrNull { o -> trial(o) != null } ?: all.firstOrNull { it.offerId == null } ?: all.firstOrNull() }

    private fun trial(o: ProductDetails.SubscriptionOfferDetails) =
        o.pricingPhases.pricingPhaseList.firstOrNull { it.priceAmountMicros == 0L }?.billingPeriod

    /** What Google Play sells: {price: "₹99.00", micros, currency, period: "P1M", trial: "P1W" or null} */
    @PluginMethod
    fun plan(call: PluginCall) = load(call) { _, d ->
        val o = offer(d)
        val p = o?.pricingPhases?.pricingPhaseList?.lastOrNull()
        if (o == null || p == null) call.reject("Pro isn’t on sale in Google Play yet", BillingResponseCode.ITEM_UNAVAILABLE.toString())
        else call.resolve(JSObject().put("price", p.formattedPrice).put("micros", p.priceAmountMicros)
            .put("currency", p.priceCurrencyCode).put("period", p.billingPeriod).put("trial", trial(o)))
    }

    /** Google Play's own payment sheet. Resolves once paid ({token}), or {pending: true} while a payment is on its way */
    @PluginMethod
    fun buy(call: PluginCall) = load(call) { c, d ->
        val o = offer(d)
        if (o == null) { call.reject("Pro isn’t on sale in Google Play yet", BillingResponseCode.ITEM_UNAVAILABLE.toString()); return@load }
        val params = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(
            BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d).setOfferToken(o.offerToken).build())).build()
        activity.runOnUiThread {
            buying?.reject("Cancelled", BillingResponseCode.USER_CANCELED.toString())
            buying = call
            val r = c.launchBillingFlow(activity, params)
            if (r.responseCode != BillingResponseCode.OK) { buying = null; fail(call, r) }
        }
    }

    private fun onPurchases(r: BillingResult, purchases: List<Purchase>?) {
        val call = buying
        buying = null
        // after Google's sheet has opened, a declined card comes back as "billing unavailable" too: the phone is fine
        if (r.responseCode == BillingResponseCode.BILLING_UNAVAILABLE) {
            call?.reject("The payment didn’t go through, so you weren’t charged. Try again, or choose another way to pay", r.responseCode.toString()); return
        }
        if (r.responseCode != BillingResponseCode.OK) { call?.let { fail(it, r) }; return }
        val p = purchases.orEmpty().firstOrNull { it.products.contains(PRO) }
        if (p == null) { call?.reject("Google Play didn’t confirm the purchase. Tap Restore Pro in a minute", "-1"); return }
        acknowledge(p)
        val out = out(p)
        call?.resolve(out)
        // a purchase finished outside the app (a payment that was pending): the page hears of it too
        notifyListeners("purchase", out)
    }

    private fun out(p: Purchase) = JSObject().put("token", if (p.purchaseState == Purchase.PurchaseState.PURCHASED) p.purchaseToken else null)
        .put("pending", p.purchaseState == Purchase.PurchaseState.PENDING).put("renews", p.isAutoRenewing)

    private fun acknowledge(p: Purchase) {
        if (p.purchaseState != Purchase.PurchaseState.PURCHASED || p.isAcknowledged) return
        make().acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.purchaseToken).build()) { }
    }

    /** What this Google account has bought: {purchases: [{token, pending, renews}]} (empty: nothing, or it has ended) */
    @PluginMethod
    fun purchases(call: PluginCall) = ready(call) { c ->
        c.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build()) { r, list ->
            if (r.responseCode != BillingResponseCode.OK) fail(call, r)
            else {
                val mine = list.filter { it.products.contains(PRO) }
                mine.forEach { acknowledge(it) }
                call.resolve(JSObject().put("purchases", JSArray().apply { mine.forEach { put(out(it)) } }))
            }
        }
    }

    /** Google Play's page for this subscription: change the payment method, or cancel */
    @PluginMethod
    fun manage(call: PluginCall) {
        val url = "https://play.google.com/store/account/subscriptions?sku=$PRO&package=${context.packageName}"
        try { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))); call.resolve() }
        catch (e: Exception) { call.reject("Couldn’t open Google Play") }
    }

    override fun handleOnDestroy() { client?.endConnection(); client = null; super.handleOnDestroy() }

    companion object { private const val PRO = "pro"; private const val PLAN = "monthly" }
}
