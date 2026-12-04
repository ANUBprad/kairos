import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";

interface HeroProps {
  isAuthenticated?: boolean;
}

const HERO_IMAGE = "/landing/golden-valley-wide.webp";

const SOURCES = [
  "PDFs",
  "Web pages",
  "YouTube",
  "Google Drive",
  "Notion",
  "Markdown",
];

export function Hero({ isAuthenticated = false }: HeroProps) {
  return (
    <section
      id="landing-hero"
      className="kairos-hero relative isolate flex min-h-[620px] flex-col justify-end overflow-hidden pb-16 pt-32 sm:min-h-[700px] sm:pb-20 lg:min-h-[760px] lg:justify-center lg:pb-24 lg:pt-32 xl:min-h-[820px]"
      aria-labelledby="hero-heading"
    >
      <div aria-hidden="true" className="kairos-hero-media">
        <Image
          src={HERO_IMAGE}
          alt=""
          fill
          preload
          sizes="100vw"
          className="kairos-hero-image"
        />
        <div className="kairos-hero-scrim" />
        <div className="kairos-hero-warmth" />
        <div className="kairos-hero-vignette" />
      </div>

      <div className="kairos-section-wrap relative z-10 w-full">
        <div className="kairos-hero-copy">
          <p className="kairos-hero-eyebrow">
            Your knowledge. Connected. Intelligent.
          </p>

          <h1 id="hero-heading" className="kairos-hero-title">
            Turn your knowledge into <em>clarity.</em>
          </h1>

          <p className="kairos-hero-lede">
            Bring your documents and knowledge together. Ask questions,
            discover insights, and create meaningful work with AI — with every
            answer still attached to the source it came from.
          </p>

          <div className="kairos-hero-actions">
            <Link
              href={isAuthenticated ? "/dashboard" : "/signup"}
              className="kairos-button kairos-button-primary kairos-hero-cta"
            >
              {isAuthenticated ? "Open dashboard" : "Get Started"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="#product" className="kairos-hero-cta-secondary">
              Explore Kairos
              <ArrowDown className="size-4" aria-hidden="true" />
            </Link>
          </div>

          <ul className="kairos-hero-sources" aria-label="Supported sources">
            {SOURCES.map((source) => (
              <li key={source}>{source}</li>
            ))}
          </ul>
        </div>
      </div>

      <Link
        href="#product"
        className="kairos-hero-scroll"
        aria-label="Scroll to the product introduction"
      >
        Scroll
      </Link>
    </section>
  );
}
