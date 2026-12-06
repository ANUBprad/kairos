import { SiteNav } from "../components/home/site-nav";
import { Hero } from "../components/home/hero";
import { Workflow } from "../components/home/workflow";
import { CinematicPipeline } from "../components/home/cinematic-pipeline";
import { FeatureRows } from "../components/home/feature-rows";
import { ScrollReveal } from "../components/home/scroll-motion";
import { UseCases } from "../components/home/use-cases";
import { SiteFooter } from "../components/home/site-footer";

const metadata = {
  title: "Kairos — Turn your knowledge into clarity",
  description:
    "Kairos turns your PDFs, pages, and transcripts into cited answers, study material, and a podcast you can interrupt.",
};

export default function HomePage() {
  return (
    <div className="kairos-landing flex min-h-screen flex-col bg-background text-foreground">
      <SiteNav />

      <main id="main-content" className="flex-1">
        <Hero />
        <Workflow />
        <ScrollReveal>
          <CinematicPipeline />
        </ScrollReveal>
        <FeatureRows />
        <UseCases />
      </main>

      <SiteFooter />
    </div>
  );
}