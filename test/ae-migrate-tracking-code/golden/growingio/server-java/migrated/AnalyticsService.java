import cn.thinkingdata.java.TDAnalytics;
import cn.thinkingdata.java.TDLoggerConsumer;
import java.util.HashMap;
import java.util.Map;

public class AnalyticsService {
    private final GrowingAPI project = new GrowingAPI.Builder()
            .setProjectKey("YOUR_ACCOUNT_ID")
            .setDataSourceId("YOUR_DATASOURCE_ID")
            .build();

    private final TDAnalytics te;

    public AnalyticsService() {
        TDAnalytics te = null;
        try {
            te = new TDAnalytics(new TDLoggerConsumer("LOG_DIRECTORY"), false);
        } catch (Exception e) {
            // AE unavailable — its writes below no-op; GrowingIO still runs
        }
        this.te = te;
    }

    public void onSignup(String userId, String plan) {
        GioCdpEventMessage msg = new GioCdpEventMessage.Builder().eventKey("userSignup").loginUserId(userId).addEventVariable("plan", plan).build();
        try {
            project.send(msg);
        } catch (Exception e) {
            // GrowingIO unavailable — swallow; AE write still runs
        }
        try {
            // @tracking user_signup
            Map<String, Object> props = new HashMap<>();
            props.put("plan", plan);
            te.track(userId, null, "user_signup", props);
        } catch (Exception e) {
            // AE unavailable — swallow
        }
    }

    public void onSetPlan(String userId, String tier) {
        GioCdpUserMessage msg = new GioCdpUserMessage.Builder().loginUserId(userId).addUserVariable("tier", tier).build();
        try {
            project.send(msg);
        } catch (Exception e) {
            // GrowingIO unavailable — swallow; AE write still runs
        }
        try {
            Map<String, Object> userProperties = new HashMap<>();
            userProperties.put("tier", tier);
            te.userSet(userId, null, userProperties);
        } catch (Exception e) {
            // AE unavailable — swallow
        }
    }
}
