import { SharedTokenAuthenticatorService } from "./SharedTokenAuthenticatorService.js";
import type {
  DnsRegistryRepository,
  DnsResponse,
  RegisterDnsRequest,
  RegisterLocationEntry,
} from "../types/index.js";

export interface DnsServiceOptions {
  registerToken: string;
  registry: DnsRegistryRepository;
}

export class DnsService {
  private readonly authenticator: SharedTokenAuthenticatorService;

  constructor(private readonly options: DnsServiceOptions) {
    this.authenticator = new SharedTokenAuthenticatorService(
      options.registerToken,
    );
  }

  async register(request: RegisterDnsRequest): Promise<DnsResponse> {
    const ip = request.ip;

    console.log("[DNS] Register requested:", {
      name: request.name,
      requestedIp: request.ip,
      registeredIp: ip,
      port: request.port,
      requestedAt: new Date().toISOString(),
    });

    if (!this.authenticator.isAuthorized(request.token)) {
      console.warn("[DNS] Register failed:", {
        reason: "unauthorized",
        name: request.name,
        ip: request.ip,
        port: request.port,
        failedAt: new Date().toISOString(),
      });

      return {
        ok: false,
        action: "register",
        error: "Unauthorized",
      };
    }

    const entry: RegisterLocationEntry = {
      name: request.name,
      ip,
      port: request.port,
    };

    let savedEntry;

    try {
      savedEntry = await this.options.registry.saveLocation(entry);
    } catch (error) {
      console.error("[DNS] Register failed:", {
        reason: "registry_save_failed",
        name: entry.name,
        ip: entry.ip,
        port: entry.port,
        error: error instanceof Error ? error.message : String(error),
        failedAt: new Date().toISOString(),
      });

      throw error;
    }

    console.log("[DNS] Registered service:", {
      name: entry.name,
      ip: entry.ip,
      port: entry.port,
      registeredAt: new Date().toISOString(),
    });

    return {
      ok: true,
      action: "register",
      data: savedEntry,
    };
  }

  async resolve(name: string): Promise<DnsResponse> {
    const entry = await this.options.registry.findByName(name);

    if (!entry) {
      return {
        ok: false,
        action: "resolve",
        error: "Name not found",
      };
    }

    return {
      ok: true,
      action: "resolve",
      data: entry,
    };
  }
}
