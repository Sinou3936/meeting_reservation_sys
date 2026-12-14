import { App } from "@slack/bolt";

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,
  signingSecret: process.env.SLACK_SIGNING_SECRET,
});

// 앱 멘션을 받으면 응답 (이후 api 에이전트 호출로 교체 예정)
app.event("app_mention", async ({ say }) => {
  await say("회의실 예약 봇입니다. 준비 중이에요.");
});

(async () => {
  await app.start(Number(process.env.SLACK_PORT ?? 3001));
  console.log("slack 봇 실행 중");
})();
