// 평가 전용 DB 주소를 정한다. PrismaClient가 만들어지기 전에 가장 먼저 불러와야 한다.
// 평가는 예약을 모두 지우므로, 개발 DB를 쓰지 않도록 DB 이름이 _eval로 끝나는지 확인한다.
function resolveEvalDatabaseUrl(): string {
  const explicit = process.env.EVAL_DATABASE_URL;
  const source = explicit || process.env.DATABASE_URL;
  if (!source) throw new Error("DATABASE_URL이 없습니다. .env를 확인하세요.");

  const url = new URL(source);
  // 따로 지정하지 않으면 개발 DB와 같은 서버에 "<DB 이름>_eval"을 쓴다
  if (!explicit) url.pathname = `${url.pathname}_eval`;
  if (!url.pathname.endsWith("_eval")) {
    throw new Error("평가용 DB 이름은 _eval로 끝나야 합니다. EVAL_DATABASE_URL을 확인하세요.");
  }
  return url.toString();
}

process.env.DATABASE_URL = resolveEvalDatabaseUrl();
