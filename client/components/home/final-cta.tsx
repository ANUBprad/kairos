import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { ScrollReveal } from "./scroll-motion";

interface FinalCtaProps {
  isAuthenticated?: boolean;
}

export function FinalCta({ isAuthenticated = false }: FinalCtaProps) {
  const href = isAuthenticated ? "/dashboard" : "/signup";
  const label = isAuthenticated ? "Open dashboard" : "Start with Kairos";

  return (
    <section
      id="get-started"
      className="kairos-cta-band relative scroll-mt-24 overflow-hidden py-28 sm:py-32"
      aria-labelledby="final-cta-heading"
    >
      <div aria-hidden="true" className="absolute inset-0">
        <Image
          src="/landing/valley.jpg"
          alt=""
          fill
          sizes="100vw"
          className="kairos-cta-image"
        />
        <div className="kairos-cta-scrim" />
      </div>

      <div className="kairos-section-wrap relative z-10 text-center">
        <ScrollReveal>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5">
            <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
            <span className="kairos-kicker text-foreground-secondary">
              A clearer way to work
            </span>
          </span>
        </ScrollReveal>

        <ScrollReveal delay={80}>
          <h2
            id="final-cta-heading"
            className="kairos-editorial-title mx-auto mt-7 max-w-4xl text-[40px] sm:text-[58px] lg:text-[70px]"
          >
            Your knowledge deserves
            <br className="hidden sm:block" /> more than storage.
          </h2>
        </ScrollReveal>

        <ScrollReveal delay={140}>
          <p className="kairos-lede mx-auto mt-6 max-w-2xl text-[15px] sm:text-base">
            Bring the documents you already trust into one workspace. Ask
            grounded questions, follow every citation, and leave with work you
            can defend.
          </p>
        </ScrollReveal>

        <ScrollReveal delay={200}>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link href={href} className="kairos-button kairos-button-primary">
              {label}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="#product" className="kairos-button kairos-button-secondary">
              Explore the product
            </Link>
          </div>

          <p className="mt-8 font-mono text-[10px] uppercase tracking-[0.14em] text-foreground-muted">
            PDFs · Web pages · YouTube · Google Drive · Notion
          </p>
        </ScrollReveal>
      </div>
    </section>
  );
}
