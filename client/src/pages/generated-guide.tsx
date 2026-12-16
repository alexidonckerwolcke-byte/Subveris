import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { CancelGuidePage, type CancelGuide } from "@/components/cancel-guide-layout";
import { generatedGuideLoaders } from "@/content/generated-guides";
import NotFound from "./not-found";

/** A cancellation guide written by the marketing SEO agent (client/src/content/generated-guides). */
export default function GeneratedGuidePage() {
  const [location] = useLocation();
  const path = location.replace(/\/+$/, "") || "/";
  const [loaded, setLoaded] = useState<{ path: string; guide: CancelGuide | null }>({ path: "", guide: null });

  useEffect(() => {
    let active = true;
    const load = generatedGuideLoaders[path];
    if (!load) {
      setLoaded({ path, guide: null });
      return;
    }
    load()
      .then((module) => { if (active) setLoaded({ path, guide: module.default as CancelGuide }); })
      .catch(() => { if (active) setLoaded({ path, guide: null }); });
    return () => { active = false; };
  }, [path]);

  if (loaded.path !== path) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">Loading...</div>;
  }
  if (!loaded.guide) return <NotFound />;
  return <CancelGuidePage key={path} guide={loaded.guide} />;
}
