"use client";

import React, { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

interface IntegrationItem {
  name: string;
  logo: string;
  darkLogo?: string;
  invertInDark?: boolean;
  logoWidth: number;
  logoHeight: number;
}

/**
 * Only brands the application actually uses appear here. Each item shows a
 * single authentic logo and its name; source formats belong to the workflow.
 */
const ITEMS: IntegrationItem[] = [
  {
    name: "Google Drive",
    logo: "/integrations/google-drive-logo.png",
    logoWidth: 48,
    logoHeight: 48,
  },
  {
    name: "Notion",
    logo: "/integrations/notion-logo.webp",
    darkLogo: "/integrations/notion-logo-white.webp",
    logoWidth: 46,
    logoHeight: 46,
  },
  {
    name: "GitHub",
    logo: "/integrations/github.svg",
    invertInDark: true,
    logoWidth: 46,
    logoHeight: 46,
  },
  {
    name: "YouTube",
    logo: "/integrations/youtube.svg",
    logoWidth: 50,
    logoHeight: 50,
  },
  {
    name: "Firecrawl",
    logo: "/integrations/firecrawl.png",
    logoWidth: 46,
    logoHeight: 46,
  },
  {
    name: "Tavily",
    logo: "/integrations/tavily.svg",
    invertInDark: true,
    logoWidth: 46,
    logoHeight: 46,
  },
  {
    name: "Pinecone",
    logo: "/integrations/pinecone.png",
    invertInDark: true,
    logoWidth: 46,
    logoHeight: 46,
  },
  {
    name: "ElevenLabs",
    logo: "/integrations/elevenlabs.svg",
    invertInDark: true,
    logoWidth: 42,
    logoHeight: 42,
  },
  {
    name: "Mem0",
    logo: "/integrations/mem0.svg",
    invertInDark: true,
    logoWidth: 120,
    logoHeight: 38,
  },
];

function LogoImage({ item }: { item: IntegrationItem }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className="kairos-integration-fallback" aria-hidden="true">
        <span />
      </span>
    );
  }

  const imageClass = cn("kairos-integration-logo", item.invertInDark && "dark:invert");

  if (item.darkLogo) {
    return (
      <span className="kairos-integration-logo-pair">
        <Image
          src={item.logo}
          alt=""
          aria-hidden="true"
          width={item.logoWidth}
          height={item.logoHeight}
          className={cn(imageClass, "dark:hidden")}
          draggable={false}
          unoptimized
          onError={() => setFailed(true)}
        />
        <Image
          src={item.darkLogo}
          alt=""
          aria-hidden="true"
          width={item.logoWidth}
          height={item.logoHeight}
          className={cn(imageClass, "hidden dark:block")}
          draggable={false}
          unoptimized
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <Image
      src={item.logo}
      alt=""
      aria-hidden="true"
      width={item.logoWidth}
      height={item.logoHeight}
      className={imageClass}
      draggable={false}
      unoptimized
      onError={() => setFailed(true)}
    />
  );
}

export function IntegrationsGrid() {
  return (
    <ul
      className="kairos-integrations-grid"
      aria-label="Connected sources and services"
    >
      {ITEMS.map((item) => (
        <li key={item.name} data-logo-src={item.logo} className="kairos-integration">
          <span className="kairos-integration-logo-frame">
            <LogoImage item={item} />
          </span>
          <span className="kairos-integration-name">{item.name}</span>
        </li>
      ))}
    </ul>
  );
}
