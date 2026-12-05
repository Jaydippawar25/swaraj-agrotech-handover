import React from "react";
import {
  Cpu,
  FlaskConical,
  ScanLine,
  ShieldCheck,
  Sprout,
  Tractor,
} from "./icons";
import type { LandingServiceItem } from "./data";

export function ServiceIcon({
  name,
  className = "h-6 w-6",
}: {
  name: LandingServiceItem["iconName"];
  className?: string;
}) {
  switch (name) {
    case "Sprout":
      return <Sprout className={className} />;
    case "ScanLine":
      return <ScanLine className={className} />;
    case "Tractor":
      return <Tractor className={className} />;
    case "FlaskConical":
      return <FlaskConical className={className} />;
    case "Cpu":
      return <Cpu className={className} />;
    case "ShieldCheck":
      return <ShieldCheck className={className} />;
    default:
      return <Sprout className={className} />;
  }
}
