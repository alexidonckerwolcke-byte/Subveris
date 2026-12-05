import { useEffect } from "react";

export default function WhySubverisRedirect() {
  useEffect(() => {
    window.location.replace("/why-subveris");
  }, []);

  return (
    <main>
      <h1>Why Subveris</h1>
      <p>Redirecting to <a href="/why-subveris">Why Subveris</a>.</p>
    </main>
  );
}
