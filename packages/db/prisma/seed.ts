import { prisma } from "../src/index";

// 개발용 초기 데이터. 이름/슬랙ID 기준 upsert라 여러 번 실행해도 안전하다.
async function main() {
  const rooms = [
    { name: "회의실 A", capacity: 4 },
    { name: "회의실 B", capacity: 8 },
    { name: "회의실 C", capacity: 12 },
  ];

  for (const room of rooms) {
    await prisma.room.upsert({
      where: { name: room.name },
      update: { capacity: room.capacity },
      create: room,
    });
  }

  await prisma.user.upsert({
    where: { slackId: "U_DEMO" },
    update: {},
    create: { slackId: "U_DEMO", name: "데모 사용자" },
  });

  console.log(`시드 완료: 회의실 ${rooms.length}개, 데모 사용자 1명`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
