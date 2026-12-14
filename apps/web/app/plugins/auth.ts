/** A 401 from any call means the session is gone: forget the user and go to login. */
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook("api:unauthorized", async () => {
    useState("auth-user").value = null;
    if (import.meta.client && useRoute().meta.access !== "public") {
      await navigateTo("/iniciar-sesion");
    }
  });
});
