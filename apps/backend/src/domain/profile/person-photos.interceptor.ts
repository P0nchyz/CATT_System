import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import type { Request } from "express";
import { from, mergeMap, type Observable } from "rxjs";
import { ProfileService } from "./profile.service.js";

/** A person in a payload: `userId` plus an `avatarId` key (null until this fills it in). */
type Person = { userId: string; avatarId: string | null };
const isPerson = (v: object): v is Person =>
  "avatarId" in v && "userId" in v && typeof (v as Person).userId === "string";

function collect(value: unknown, found: Person[] = []): Person[] {
  if (Array.isArray(value)) value.forEach((v) => collect(v, found));
  else if (value && typeof value === "object") {
    if (isPerson(value)) found.push(value);
    Object.values(value).forEach((v) => collect(v, found));
  }
  return found;
}

/**
 * Fills `avatarId` on every person in a response (an object with `userId` and an `avatarId` key):
 * the photo is sent only where the viewer may see that profile, so the browser never gets a 404.
 * Payload mappers leave it `null`; the controllers of the pages with many people use this.
 */
@Injectable()
export class PersonPhotosInterceptor implements NestInterceptor {
  constructor(private readonly profiles: ProfileService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const auth = context.switchToHttp().getRequest<Request>().auth;
    return next.handle().pipe(
      mergeMap((body) =>
        from(
          (async () => {
            const people = auth ? collect(body) : [];
            if (people.length === 0) return body;
            const photos = await this.profiles.avatarsFor(auth!, [
              ...new Set(people.map((p) => p.userId)),
            ]);
            for (const p of people) p.avatarId = photos.get(p.userId) ?? null;
            return body;
          })(),
        ),
      ),
    );
  }
}
