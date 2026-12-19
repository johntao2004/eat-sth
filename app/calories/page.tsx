import type { Metadata } from "next";
import Link from "next/link";
import { CalorieScanner } from "../../components/CalorieScanner";
import { PageShell } from "../../components/PageShell";

export const metadata: Metadata = {
  title: "拍卡路里｜就这个",
  description: "拍一张餐食照片，快速估算食物热量与蛋白质、碳水、脂肪占比。",
};

export default function CaloriesPage() {
  return (
    <PageShell
      className="calorie-page"
      brandHref="/"
      brandLabel="返回就这个首页"
      topbarAction={(
        <Link className="topbar-link" href="/history">
          历史选择
        </Link>
      )}
      footerText="吃得开心，也心里有数"
      showThirdFloaty
    >
      <CalorieScanner />
    </PageShell>
  );
}
