import type { MetadataRoute } from "next";

/** What a phone needs to put PM System on its home screen. "minimal-ui" keeps a Back
 *  button. The pictures are app/icon.svg, drawn edge to edge: phones cut the corners. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PM System",
    short_name: "PM System",
    description: "Preventive maintenance scheduling and work logs",
    start_url: "/",
    display: "minimal-ui",
    background_color: "#f1f5f7",
    theme_color: "#f1f5f7",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
