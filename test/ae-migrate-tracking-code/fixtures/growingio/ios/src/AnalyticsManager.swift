import GrowingAutotracker

class AnalyticsManager {
    func onLogin(userId: String) {
        Autotracker.setLoginUserId(userId)
    }

    func onViewItem(itemId: String, price: Double) {
        let props: [String: Any] = ["item_id": itemId, "price": price]
        Autotracker.track("viewItem", attributes: props)
    }

    func onSetGeneralProps(channel: String) {
        Autotracker.setGeneralProps(["channel": channel])
    }

    func onSetPlan(plan: String) {
        Autotracker.setLoginUserAttributes(["plan": plan])
    }

    func onLogout() {
        Autotracker.cleanLoginUserId()
    }
}
