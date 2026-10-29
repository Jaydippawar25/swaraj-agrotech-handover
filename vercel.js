/**
 * Vercel configuration object.
 * Note: Vercel CLI and deployment platform read `vercel.json` natively.
 * This file exports the same configuration for JS-based tooling or references.
 */
module.exports = {
  $schema: "https://openapi.vercel.sh/vercel.json",
  framework: "nextjs",
  buildCommand: "npm run build",
  installCommand: "npm ci",
  regions: ["bom1"],
  cleanUrls: true,
  headers: [
    {
      source: "/(.*)",
      headers: [
        {
          key: "X-Content-Type-Options",
          value: "nosniff",
        },
        {
          key: "X-Frame-Options",
          value: "DENY",
        },
        {
          key: "Referrer-Policy",
          value: "strict-origin-when-cross-origin",
        },
      ],
    },
  ],
};
