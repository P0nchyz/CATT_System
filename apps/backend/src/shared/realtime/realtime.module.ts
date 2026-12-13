import { Global, Module } from "@nestjs/common";
import { SecurityModule } from "../security/index.js";
import { RealtimeGateway } from "./realtime.gateway.js";

/** The websocket of every tab. Global: any module may ask `RealtimeGateway.isViewing`. */
@Global()
@Module({ imports: [SecurityModule], providers: [RealtimeGateway], exports: [RealtimeGateway] })
export class RealtimeModule {}
