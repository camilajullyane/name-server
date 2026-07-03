import net from "node:net";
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
  hostIp?: string;
}

export class DnsService {
  private readonly authenticator: SharedTokenAuthenticatorService;
  private readonly hostIp: string | undefined;

  constructor(private readonly options: DnsServiceOptions) {
    this.authenticator = new SharedTokenAuthenticatorService(
      options.registerToken,
    );
    this.hostIp = this.validateHostIp(options.hostIp);
  }

  async register(request: RegisterDnsRequest): Promise<DnsResponse> {
    const ip = this.hostIp ?? request.ip;

    console.log("[DNS] Register requested:", {
      name: request.name,
      ip,
      port: request.port,
      requestedAt: new Date().toISOString(),
    });

    if (!this.authenticator.isAuthorized(request.token)) {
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

    const savedEntry = await this.options.registry.saveLocation(entry);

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

  private validateHostIp(hostIp: string | undefined): string | undefined {
    if (!hostIp) {
      return undefined;
    }

    if (net.isIP(hostIp.trim()) === 0) {
      throw new Error("HOST_IP must be a valid IP address");
    }

    return hostIp.trim();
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
