import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "تعبئة النماذج",
  description: "تعبئة نموذج Microsoft Forms محلياً حسب أعداد الخيارات والعدد الكلي ومتوسط وقت الإجابة.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
