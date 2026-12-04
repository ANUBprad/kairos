import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), "utf8");
}

const page = readFileSync(
  fileURLToPath(new URL("../../app/page.tsx", import.meta.url)),
  "utf8",
);
const globals = readFileSync(
  fileURLToPath(new URL("../../app/globals.css", import.meta.url)),
  "utf8",
);

test("landing sections render in one continuous narrative order", () => {
  const sectionTags = [
    "<Hero",
    "<ProductIntro",
    "<Workflow",
    "<CinematicPipeline",
    "<IntegrationsStrip",
    "<GroundingIntro",
    "<FeatureRows",
    "<UseCases",
  ];
  const positions = sectionTags.map((tag) => page.indexOf(tag));

  positions.forEach((position, index) => {
    assert.ok(position >= 0, `${sectionTags[index]} is rendered on the landing page`);
    if (index > 0) {
      assert.ok(position > positions[index - 1], `${sectionTags[index]} follows ${sectionTags[index - 1]}`);
    }
  });
});

test("landing anchors are defined exactly once", () => {
  const workflow = source("workflow.tsx");
  const pipeline = source("cinematic-pipeline.tsx");
  const integrations = source("integrations-strip.tsx");
  const grounding = source("grounding-intro.tsx");
  const features = source("feature-rows.tsx");
  const useCases = source("use-cases.tsx");

  assert.equal((workflow.match(/^\s+id="workflow"/gm) ?? []).length, 1);
  assert.equal((pipeline.match(/^\s+id="pipeline"/gm) ?? []).length, 1);
  assert.doesNotMatch(pipeline, /id="workflow"/);
  assert.match(integrations, /id="sources"/);
  assert.match(grounding, /id="grounding"/);
  assert.match(features, /id="features"/);
  assert.match(useCases, /id="use-cases"/);
  assert.match(features, /id: "source-library"/);
  assert.doesNotMatch(features, /id: "sources"/);

  const anchoredSources = {
    workflow,
    pipeline,
    integrations,
    grounding,
    features,
    useCases,
  };
  const ids = Object.values(anchoredSources).flatMap((text) => [
    ...Array.from(text.matchAll(/(?:^|\s)id="([^"]+)"/g), (match) => match[1]),
    ...Array.from(text.matchAll(/id: "([^"]+)"/g), (match) => match[1]),
  ]);
  assert.equal(
    new Set(ids).size,
    ids.length,
    `Landing IDs must be unique; found: ${ids.join(", ")}`,
  );
});

test("hero uses a local valley photograph with a theme-aware treatment", () => {
  const hero = source("hero.tsx");

  assert.match(hero, /const HERO_IMAGE = "\/landing\/valley\.jpg";/);
  assert.match(
    hero,
    /<Image[\s\S]*?src=\{HERO_IMAGE\}[\s\S]*?fill[\s\S]*?preload[\s\S]*?sizes="100vw"/,
  );
  assert.match(hero, /aria-hidden="true" className="kairos-hero-media"/);
  assert.match(hero, /className="kairos-hero-scrim"/);
  assert.match(hero, /className="kairos-hero-warmth"/);
  assert.match(hero, /Your knowledge\. Connected\. Intelligent\./);
  assert.match(hero, /Turn your knowledge into <em>clarity\.<\/em>/);
  assert.match(hero, /Get Started/);
  assert.match(hero, /Explore Kairos/);
  assert.match(hero, /isAuthenticated \? "\/dashboard" : "\/signup"/);
  assert.match(hero, /href="#product"/);
  assert.doesNotMatch(hero, /sunrise-beach|\.mp4|<video|new IntersectionObserver/);

  assert.match(globals, /\.kairos-hero-image \{[\s\S]*?object-fit: cover/);
  assert.match(globals, /:root:not\(\.dark\) \.kairos-hero-scrim/);
  assert.match(globals, /\.kairos-hero-scrim \{[\s\S]*?linear-gradient/);

  const asset = "../../public/landing/valley.jpg";
  const path = fileURLToPath(new URL(asset, import.meta.url));
  assert.ok(existsSync(path), `${asset} exists`);
  assert.ok(statSync(path).size > 100_000, `${asset} is a real photograph`);
  assert.ok(
    !existsSync(
      fileURLToPath(new URL("../../public/landing/sunrise-beach.mp4", import.meta.url)),
    ),
    "the previous beach video is removed",
  );
});

test("product introduction pairs real screenshots with the product anchor", () => {
  const intro = source("product-intro.tsx");

  assert.match(intro, /id="product"/);
  assert.match(intro, /src="\/landing\/grounded-chat\.png"/);
  assert.match(intro, /src="\/landing\/source\.png"/);
  assert.match(intro, /alt="Kairos chat/);
  assert.match(intro, /from the live product/);
  assert.doesNotMatch(intro, /testimonial|customer|% faster|trusted by/i);
});

test("footer keeps legal and support routes", () => {
  const footer = source("site-footer.tsx");
  assert.match(footer, /href: "\/terms"/);
  assert.match(footer, /href: "\/privacy"/);
  assert.match(footer, /href: "\/support"/);
  assert.match(footer, /href: "\/pricing"/);
});

test("footer is a clean link block over a layered landscape scene", () => {
  const footer = source("site-footer.tsx");

  assert.equal((footer.match(/heading: "/g) ?? []).length, 3);
  for (const heading of ["Product", "Resources", "Account"]) {
    assert.match(footer, new RegExp(`heading: "${heading}"`));
  }
  assert.match(footer, /<nav\s+aria-label="Footer"/);
  assert.match(footer, /href: "\/signup"/);
  assert.doesNotMatch(footer, /href: "#"/);
  assert.doesNotMatch(footer, /<video\b/i);
  assert.doesNotMatch(footer, /Start with Kairos/);
  assert.doesNotMatch(footer, /kairos-footer-atmosphere|kairos-footer-topline|kairos-footer-meta/);

  assert.match(footer, /aria-hidden="true" className="kairos-footer-scene"/);
  assert.match(footer, /className="kairos-footer-scene-bg-layer"/);
  assert.match(footer, /className="kairos-footer-scene-front-layer"/);
  assert.match(footer, /className="kairos-footer-wordmark">KAIROS</);
  assert.match(footer, /\/landing\/footer-valley-wide\.webp/);
  assert.match(footer, /\/landing\/footer-valley-wide-front\.webp/);
  assert.match(footer, /\/landing\/footer-valley-tall\.webp/);
  assert.match(footer, /\/landing\/footer-valley-tall-front\.webp/);
  assert.match(footer, /<source media="\(min-width: 768px\)"/);

  assert.match(globals, /\.kairos-footer-scene \{[\s\S]*?height: var\(--footer-scene-height\)/);
  assert.match(globals, /\.kairos-footer-scene-bg,[\s\S]*?object-fit: cover/);
  assert.match(globals, /\.kairos-footer-wordmark \{[\s\S]*?font-size: clamp\(/);
  assert.match(globals, /\.kairos-footer-wordmark \{[\s\S]*?line-height: 0\.82/);
  assert.match(globals, /\.dark \.kairos-footer-wordmark \{/);
  assert.match(globals, /\.kairos-footer-scene-front-layer \{[\s\S]*?z-index: 3/);
  assert.match(globals, /\.kairos-footer-wordmark \{[\s\S]*?z-index: 2/);
  assert.doesNotMatch(globals, /\.kairos-footer-atmosphere/);

  for (const asset of [
    "../../public/landing/footer-valley-wide.webp",
    "../../public/landing/footer-valley-wide-front.webp",
    "../../public/landing/footer-valley-tall.webp",
    "../../public/landing/footer-valley-tall-front.webp",
  ]) {
    const path = fileURLToPath(new URL(asset, import.meta.url));
    assert.ok(existsSync(path), `${asset} exists`);
    assert.ok(statSync(path).size > 20_000, `${asset} is a real landscape layer`);
  }
});

test("connected research uses verified brands in a compact static grid", () => {
  const integrations = source("integrations-strip.tsx");
  const grid = source("integrations-grid.tsx");

  assert.match(integrations, /<IntegrationsGrid \/>/);
  assert.doesNotMatch(
    integrations,
    /Files and links|Connected accounts|Source types|Processing services/,
  );
  assert.doesNotMatch(integrations, /Drag to explore|arrows to step|workspace settings/);
  assert.doesNotMatch(integrations, /ArrowLeft|ArrowRight/);

  for (const logo of [
    "/integrations/google-drive-logo.png",
    "/integrations/notion-logo.webp",
    "/integrations/notion-logo-white.webp",
    "/integrations/github.svg",
    "/integrations/youtube.svg",
    "/integrations/firecrawl.png",
    "/integrations/tavily.svg",
    "/integrations/pinecone.png",
    "/integrations/elevenlabs.svg",
    "/integrations/mem0.svg",
  ]) {
    assert.ok(grid.includes(logo), `${logo} is used by the integration grid`);
  }

  assert.doesNotMatch(grid, /category:/);
  assert.doesNotMatch(grid, /kairos-carousel/);
  assert.match(grid, /logoWidth: 48/);
  assert.doesNotMatch(grid, /scale\(/);
  assert.doesNotMatch(grid, /from "lucide-react"/);
  assert.doesNotMatch(
    grid,
    /setPointerCapture|releasePointerCapture|onKeyDown|ArrowLeft|ArrowRight|IntersectionObserver|ResizeObserver|matchMedia/,
  );
  assert.match(grid, /"use client"/);
  assert.match(grid, /onError=\{\(\) => setFailed\(true\)\}/);

  assert.match(globals, /\.kairos-integrations-grid \{[\s\S]*?flex-wrap: wrap/);
  assert.match(globals, /\.kairos-integration \{[\s\S]*?border-radius: 9999px/);
  assert.match(globals, /\.kairos-integration:hover/);
  assert.match(globals, /\.kairos-integration-name/);
});

test("workflow is a deterministic six-stage scroll narrative", () => {
  const workflow = source("workflow.tsx");
  const pipeline = source("cinematic-pipeline.tsx");

  for (const title of [
    "Add sources",
    "Process and index",
    "Ask a question",
    "Retrieve evidence",
    "Grounded answer",
    "Turn research into outputs",
  ]) {
    assert.match(workflow, new RegExp(`title: "${title}"`));
  }

  assert.match(workflow, /"use client"/);
  assert.match(workflow, /const STAGES: WorkflowStage\[\]/);
  assert.match(workflow, /id="workflow"/);
  assert.match(workflow, /data-active-stage=\{activeStage\}/);
  assert.match(workflow, /data-state=\{stateFor\(index, activeStage\)\}/);
  assert.match(workflow, /data-testid="workflow-demo"/);
  assert.match(workflow, /setProperty\("--workflow-progress"/);
  assert.match(workflow, /new IntersectionObserver/);
  assert.match(workflow, /requestAnimationFrame\(update\)/);
  assert.match(workflow, /no live data or backend jobs are run here/);
  assert.doesNotMatch(workflow, /\bfetch\(|axios|\/api\/|useMutation/);

  assert.doesNotMatch(pipeline, /const STAGES|Illustrative visualization/);
  assert.match(globals, /\.kairos-workflow-scroll \{[\s\S]*?height: 520vh/);
  assert.match(globals, /\.kairos-workflow-sticky \{[\s\S]*?position: sticky/);
  assert.match(
    globals,
    /prefers-reduced-motion: reduce[\s\S]*?\.kairos-workflow-panel/,
  );
});

test("scroll reveals are one-shot and disabled under reduced motion", () => {
  const motion = source("scroll-motion.tsx");
  assert.match(motion, /"use client"/);
  assert.match(motion, /data-visible="true"/);
  assert.match(motion, /dataset\.visible = "false"/);
  assert.match(motion, /observer\?\.disconnect\(\)/);
  assert.match(motion, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.match(globals, /\.kairos-reveal\[data-visible="false"\]/);
  assert.match(
    globals,
    /prefers-reduced-motion: reduce[\s\S]*?\.kairos-reveal[\s\S]*?opacity: 1 !important/,
  );
  assert.match(
    globals,
    /prefers-reduced-motion: reduce[\s\S]*?\.kairos-integration/,
  );
});

test("landing surfaces and effects use shared design tokens", () => {
  for (const token of [
    "--navy:",
    "--navy-card:",
    "--editorial-bg:",
    "--editorial-ink:",
    "--editorial-border:",
    "--editorial-surface:",
    "--pipeline-bg:",
    "--pipeline-line:",
    "--processing:",
    "--processing-deep:",
    "--processing-rgb:",
    "--processing-deep-rgb:",
    "--spark-rgb:",
    "--pipeline-shadow-card:",
    "--pipeline-shadow-badge:",
    ".kairos-landing",
    "--landing-ivory:",
    "--landing-orange:",
    "--landing-orange-text:",
    ".kairos-hero-image",
    ".kairos-nav-drawer",
    ".kairos-footer-scene",
    ".kairos-integrations-grid",
  ]) {
    assert.ok(globals.includes(token), `${token} is defined in globals.css`);
  }
});

test("rendered landing surfaces avoid hardcoded legacy brand and fixed theme colors", () => {
  const renderedSurfaces = [
    "site-nav.tsx",
    "hero.tsx",
    "product-intro.tsx",
    "workflow.tsx",
    "cinematic-pipeline.tsx",
    "integrations-strip.tsx",
    "integrations-grid.tsx",
    "scroll-motion.tsx",
    "grounding-intro.tsx",
    "feature-rows.tsx",
    "use-cases.tsx",
    "site-footer.tsx",
  ];

  for (const file of renderedSurfaces) {
    const text = source(file);
    assert.doesNotMatch(
      text,
      /\b(?:bg|text|border|divide|from|via|to)-(?:white|navy|brand-accent)\b/,
      `${file} uses theme-aware utilities`,
    );
    assert.doesNotMatch(
      text,
      /#(?:f6f7f4|0a0f14|155e56|c8f169|071225|103b36|e7f0ed|e8663a)\b/i,
      `${file} avoids legacy brand literals`,
    );
  }
});
