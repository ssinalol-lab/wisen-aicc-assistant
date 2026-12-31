package com.gsn.wisen.ipcc;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** application.yml 의 cc.* 설정 */
@ConfigurationProperties("cc")
public record CcProps(String source, boolean demoLogin, long tickMs, int trunkLines, Sim sim, Connect connect, Alert alert, Hook hook, Assist assist, Wfm wfm) {
    public record Sim(int months, String demoStart) {}
    public record Connect(String region, String instanceId, String ctrStream, String endpoint, String kinesisEndpoint,
                          String attrIvrStage, String attrDnis, String attrCtype, String customerSalt, String ccpUrl, String accessUrl) {}
    public record Wfm(String database, String workgroup, String output, int cacheSec, String athenaEndpoint) {}
    public record Alert(String teamsWebhook) {}
    public record Hook(String key) {}
    public record Assist(String url) {}
}
