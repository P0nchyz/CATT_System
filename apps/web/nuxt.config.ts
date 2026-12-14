// https://nuxt.com/docs/api/configuration/nuxt-config
import tailwindcss from "@tailwindcss/vite";

export default defineNuxtConfig({
  compatibilityDate: "2026-09-01",
  devtools: { enabled: true },
  // The API owns 3000 (see PORT in the backend env schema); keep the web dev server off it.
  devServer: { port: 3001 },
  modules: ["@pinia/nuxt", "@nuxtjs/i18n"],
  css: ["@/assets/css/main.css"],
  vite: { plugins: [tailwindcss()] },
  vue: {
    compilerOptions: { isCustomElement: (tag) => tag == "altcha-widget" },
  },
  i18n: {
    locales: [{ code: "es", language: "es-MX", file: "es.json" }],
    defaultLocale: "es",
    langDir: "locales",
  },
  runtimeConfig: {
    apiInternalBase: "http://localhost:3000",
    public: { apiBase: "/api" },
  },
  routeRules: {
    // Moved under Propuestas; old notification links still point here.
    "/consultas": { redirect: { to: "/propuestas/consultas", statusCode: 308 } },
    // Spanish route names; the old addresses (bookmarks, stored links) still work.
    "/login": { redirect: { to: "/iniciar-sesion", statusCode: 308 } },
    "/register": { redirect: { to: "/registro", statusCode: 308 } },
    "/invitation": { redirect: { to: "/invitacion", statusCode: 308 } },
    "/status": { redirect: { to: "/estado", statusCode: 308 } },
    "/profile": { redirect: { to: "/perfil", statusCode: 308 } },
    "/calendar": { redirect: { to: "/calendario", statusCode: 308 } },
    "/calendar/**": { redirect: { to: "/calendario/**", statusCode: 308 } },
    "/account/password": { redirect: { to: "/cuenta/contrasena", statusCode: 308 } },
    "/account/username": { redirect: { to: "/cuenta/usuario", statusCode: 308 } },
    "/account/sessions": { redirect: { to: "/cuenta/sesiones", statusCode: 308 } },
    "/admin/registrations": { redirect: { to: "/admin/solicitudes", statusCode: 308 } },
    "/admin/clock": { redirect: { to: "/admin/reloj", statusCode: 308 } },
    "/propuestas/new": { redirect: { to: "/propuestas/nueva", statusCode: 308 } },
  },
  nitro: {
    devProxy: {
      "/api": {
        target: "http://localhost:3000/api",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
