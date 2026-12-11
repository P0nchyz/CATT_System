import { Module } from "@nestjs/common";
import { WorkerHeartbeat } from "./worker-heartbeat.service.js";

@Module({
  providers: [WorkerHeartbeat],
})
export class WorkerHeartbeatModule {}
