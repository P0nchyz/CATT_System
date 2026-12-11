import { DynamicModule, Global, Module } from "@nestjs/common";
import { BOSS_ROLE, BossRole, BossService } from "./boss.service.js";

@Global()
@Module({})
export class QueueModule {
  /** `api` only enqueues; `worker` also runs maintenance/scheduling. */
  static register(role: BossRole): DynamicModule {
    return {
      module: QueueModule,
      providers: [{ provide: BOSS_ROLE, useValue: role }, BossService],
      exports: [BossService],
    };
  }
}
