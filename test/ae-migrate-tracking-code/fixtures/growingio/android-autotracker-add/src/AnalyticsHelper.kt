package com.example.analytics

class AnalyticsHelper {
    fun onLogin(userId: String) {
        try {
            GrowingAutotracker.get().setLoginUserId(userId)
        } catch (e: Exception) {
            println("GrowingIO login failed: $e")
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
    }
}
