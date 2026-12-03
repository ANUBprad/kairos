import { getSession } from "@/features/auth/lib/auth-server";
import {
  SiteNav,
  Hero,
  ProductIntro,
  Workflow,
  CinematicPipeline,
  IntegrationsStrip,
  GroundingIntro,
  FeatureRows,
  UseCases,
  Faq,
  FinalCta,
  SiteFooter,
  ScrollReveal,
} from "@/components/home";

export const metadata = {
  title: "Kairos — Turn your knowledge into clarity",
  description:
    "Kairos turns your PDFs, pages, and transcripts into cited answers, study material, and a podcast you can interrupt.",
};

export default async function HomePage() {
  const session = await getSession();
  const isAuthenticated = !!session;

  return (
    <div className="kairos-landing flex min-h-screen flex-col bg-background text-foreground">
      <SiteNav isAuthenticated={isAuthenticated} />

      <main id="main-content" className="flex-1">
        <Hero isAuthenticated={isAuthenticated} />
        <ProductIntro />
        <Workflow />
        <ScrollReveal>
          <CinematicPipeline />
        </ScrollReveal>
        <IntegrationsStrip />
        <GroundingIntro />
        <FeatureRows />
        <UseCases />
        <Faq />
        <FinalCta isAuthenticated={isAuthenticated} />
      </main>

      <SiteFooter />
    </div>
  );
}
