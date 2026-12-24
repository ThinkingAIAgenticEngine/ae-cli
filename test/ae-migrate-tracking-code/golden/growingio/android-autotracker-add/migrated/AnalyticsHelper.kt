package com.example.analytics

import android.content.Context
import cn.thinkingdata.android.TDAnalytics
import org.json.JSONObject

class AnalyticsHelper(context: Context) {
    init {
        try {
            TDAnalytics.init(context.applicationContext, "APP_ID", "https://YOUR_SERVER_URL")
        } catch (e: Exception) {
            // AE unavailable — its writes below no-op; GrowingIO still runs
        }
    }

    fun onLogin(userId: String) {
        try {
            GrowingAutotracker.get().setLoginUserId(userId)
        } catch (e: Exception) {
            println("GrowingIO login failed: $e")
        }
        try {
            TDAnalytics.login(userId)
        } catch (e: Exception) {
            // AE unavailable — swallow
        }
    }

    fun onViewItem(itemId: String, price: Double) {
        val attrs = HashMap<String, Any>()
        attrs["item_id"] = itemId
        attrs["price"] = price
        try {
            GrowingAutotracker.get().trackCustomEvent("viewItem", attrs)
        } catch (e: Exception) {
            println("GrowingIO track failed: $e")
        }
        try {
            // @tracking view_item
            val properties = JSONObject()
            properties.put("item_id", itemId)
            properties.put("price", price)
            TDAnalytics.track("view_item", properties)
        } catch (e: Exception) {
            // AE unavailable — swallow
        }
    }
}
