// Public API of this module. Other modules import only from here.
export { ProtocoloModule } from "./protocolo.module.js";
export { ProtocoloService } from "./protocolo.service.js";
export { ProtocoloError, asHttp as protocoloAsHttp } from "./protocolo.errors.js";
export { lockProtocolo } from "./protocolo.service.js";
export { ejecucionInclude, toEjecucionRef } from "./ejecucion-ref.js";
export { protocoloTrack, tracksOf, type Track } from "./protocolo.track.js";
