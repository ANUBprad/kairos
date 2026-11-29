"use client";
import React, { useEffect, useRef, useState } from "react";
import {
  motion,
  useAnimationFrame,
  useMotionTemplate,
  useMotionValue,
  useTransform,
} from "motion/react";
import { cn } from "@/lib/utils";
import {
  getPathPoint,
  getUsablePathLength,
  hasUsablePath,
} from "./moving-border-geometry";

export function Button({
  borderRadius = "0.75rem",
  children,
  as: Component = "button",
  containerClassName,
  borderClassName,
  duration = 2500,
  className,
  ...otherProps
}: {
  borderRadius?: string;
  children: React.ReactNode;
  as?: React.ElementType;
  containerClassName?: string;
  borderClassName?: string;
  duration?: number;
  className?: string;
} & Record<string, unknown>) {
  return (
    <Component
      className={cn(
        "relative overflow-hidden bg-transparent p-[1.5px]",
        containerClassName
      )}
      style={{
        borderRadius: borderRadius,
      }}
      {...otherProps}
    >
      <div
        className="absolute inset-0"
        style={{ borderRadius: `calc(${borderRadius} * 0.96)` }}
      >
        <MovingBorder duration={duration} rx="30%" ry="30%">
          <div
            className={cn(
              "h-20 w-20 bg-[radial-gradient(var(--foreground)_40%,transparent_60%)] dark:bg-[radial-gradient(var(--primary)_40%,transparent_60%)] opacity-80",
              borderClassName
            )}
          />
        </MovingBorder>
      </div>

      <div
        className={cn(
          "relative flex h-full w-full items-center justify-center border border-border bg-card text-foreground antialiased backdrop-blur-xl",
          className
        )}
        style={{
          borderRadius: `calc(${borderRadius} * 0.96)`,
        }}
      >
        {children}
      </div>
    </Component>
  );
}

export function MovingBorderCard({
  borderRadius = "0.75rem",
  children,
  as: Component = "div",
  containerClassName,
  borderClassName,
  duration = 2500,
  className,
  ...otherProps
}: {
  borderRadius?: string;
  children: React.ReactNode;
  as?: React.ElementType;
  containerClassName?: string;
  borderClassName?: string;
  duration?: number;
  className?: string;
} & Record<string, unknown>) {
  return (
    <Component
      className={cn(
        "relative overflow-hidden bg-transparent p-[1.5px]",
        containerClassName
      )}
      style={{
        borderRadius: borderRadius,
      }}
      {...otherProps}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ borderRadius: `calc(${borderRadius} * 0.96)` }}
      >
        <MovingBorder duration={duration} rx="30%" ry="30%">
          <div
            className={cn(
              "h-20 w-20 bg-[radial-gradient(var(--foreground)_40%,transparent_60%)] dark:bg-[radial-gradient(var(--primary)_40%,transparent_60%)] opacity-90",
              borderClassName
            )}
          />
        </MovingBorder>
      </div>

      <div
        className={cn(
          "relative h-full w-full border border-border bg-card text-foreground antialiased backdrop-blur-xl",
          className
        )}
        style={{
          borderRadius: `calc(${borderRadius} * 0.96)`,
        }}
      >
        {children}
      </div>
    </Component>
  );
}

export const MovingBorder = ({
  children,
  duration = 2500,
  rx,
  ry,
  ...otherProps
}: {
  children: React.ReactNode;
  duration?: number;
  rx?: string;
  ry?: string;
} & React.SVGProps<SVGSVGElement>) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pathRef = useRef<SVGRectElement | null>(null);
  const progress = useMotionValue<number>(0);
  const [geometryReady, setGeometryReady] = useState(false);

  useEffect(() => {
    const measure = () => {
      const ready = hasUsablePath(pathRef.current);
      setGeometryReady((current) => (current === ready ? current : ready));
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const target = svgRef.current;
    if (!target) return;

    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, [rx, ry]);

  useAnimationFrame((time) => {
    const length = getUsablePathLength(pathRef.current);
    if (length === null) {
      setGeometryReady((current) => (current ? false : current));
      return;
    }
    setGeometryReady((current) => (current ? current : true));

    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 2500;
    const pxPerMillisecond = length / safeDuration;
    progress.set((time * pxPerMillisecond) % length);
  });

  const x = useTransform(
    progress,
    (val) => getPathPoint(pathRef.current, val)?.x ?? 0
  );
  const y = useTransform(
    progress,
    (val) => getPathPoint(pathRef.current, val)?.y ?? 0
  );

  const transform = useMotionTemplate`translateX(${x}px) translateY(${y}px) translateX(-50%) translateY(-50%)`;

  return (
    <>
      {!geometryReady && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 border border-border/70"
          style={{ borderRadius: "inherit" }}
        />
      )}
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="none"
        className="absolute h-full w-full"
        width="100%"
        height="100%"
        {...otherProps}
      >
        <rect
          fill="none"
          width="100%"
          height="100%"
          rx={rx}
          ry={ry}
          ref={pathRef}
        />
      </svg>
      <motion.div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          display: "inline-block",
          transform,
        }}
      >
        {children}
      </motion.div>
    </>
  );
};
