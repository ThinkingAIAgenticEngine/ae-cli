package com.example.analytics

class AnalyticsHelper {
    fun onLogin(userId: String) {
        GrowingAutotracker.get().setLoginUserId(userId)
    }

    fun onViewItem(itemId: String, price: Double) {
        val attrs = HashMap<String, Any>()
        attrs["item_id"] = itemId
        attrs["price"] = price
        GrowingAutotracker.get().trackCustomEvent("viewItem", attrs)
    }

    fun onSetGeneralProps(channel: String) {
        val props = HashMap<String, Any>()
        props["channel"] = channel
        GrowingAutotracker.get().setGeneralProps(props)
    }

    fun onSetPlan(plan: String) {
        val attrs = HashMap<String, Any>()
        attrs["plan"] = plan
        GrowingAutotracker.get().setLoginUserAttributes(attrs)
    }

    fun onLogout() {
        GrowingAutotracker.get().cleanLoginUserId()
    }
}
