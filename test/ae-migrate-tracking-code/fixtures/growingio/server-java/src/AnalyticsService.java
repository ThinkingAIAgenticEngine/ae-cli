public class AnalyticsService {
    private final GrowingAPI project = new GrowingAPI.Builder()
            .setProjectKey("YOUR_ACCOUNT_ID")
            .setDataSourceId("YOUR_DATASOURCE_ID")
            .build();

    public void onSignup(String userId, String plan) {
        GioCdpEventMessage msg = new GioCdpEventMessage.Builder().eventKey("userSignup").loginUserId(userId).addEventVariable("plan", plan).build();
        project.send(msg);
    }

    public void onSetPlan(String userId, String tier) {
        GioCdpUserMessage msg = new GioCdpUserMessage.Builder().loginUserId(userId).addUserVariable("tier", tier).build();
        project.send(msg);
    }
}
