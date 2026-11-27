import type { NextConfig } from "next";
import withFlowbiteReact from "flowbite-react/plugin/nextjs";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Allowed third-party origins
 * - reCAPTCHA v3 (contact form): google.com/recaptcha, gstatic.com/recaptcha
 * - YouTube IFrame API + player (Music.tsx): youtube.com, youtube-nocookie.com, ytimg.com
 */
const ContentSecurityPolicy = `
  default-src 'self';
  script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}
    https://www.google.com/recaptcha/
    https://www.gstatic.com/recaptcha/
    https://www.youtube.com
    https://s.ytimg.com;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  font-src 'self' https://fonts.gstatic.com data:;
  img-src 'self' data: blob:
    https://i.ytimg.com
    https://img.youtube.com
    https://www.gstatic.com;
  media-src 'self' blob:;
  connect-src 'self'
    https://www.google.com
    https://www.youtube.com;
  frame-src 'self'
    https://www.google.com
    https://www.youtube.com
    https://www.youtube-nocookie.com;
  frame-ancestors 'self';
  base-uri 'self';
  form-action 'self';
  object-src 'none';
  ${isDev ? "" : "upgrade-insecure-requests;"}
`
  .replace(/\s{2,}/g, " ")
  .trim();

const securityHeaders = [
  { key: "Content-Security-Policy", value: ContentSecurityPolicy },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default withFlowbiteReact(nextConfig);