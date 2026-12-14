export default defineNuxtRouteMiddleware(async (to) => {
  const { user, load } = useAuth();
  await load();

  const access = to.meta.access ?? "user";
  if (access === "public") return;

  if (access === "guest") return user.value ? navigateTo("/") : undefined;

  if (!user.value) return to.path === "/iniciar-sesion" ? undefined : navigateTo("/iniciar-sesion");

  const forced = restrictedPath(user.value);
  if (access === "restricted") return forced === "/estado" ? undefined : navigateTo(forced ?? "/");
  if (forced) return to.path === forced ? undefined : navigateTo(forced);

  if (to.meta.types && !to.meta.types.includes(user.value.type)) return navigateTo("/");
});
