import net from "node:net";
import type { DnsRegistryRepository, HealthCheckTarget } from "../types/index.js";

const HEALTH_CHECK_PATH = "/health";

type HealthCheckRunStatus = "healthy" | "degraded" | "unhealthy" | "no-targets";

interface HealthCheckRunResult {
  target: HealthCheckTarget;
  healthy: boolean;
  checkedAt: Date;
  failureCount: number;
}

export interface HealthCheckServiceOptions {
  registry: DnsRegistryRepository;
  intervalMs: number;
  timeoutMs: number;
  failureThreshold: number;
}

export class HealthCheckService {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly options: HealthCheckServiceOptions) {
    if (options.intervalMs < 1) {
      throw new Error("intervalMs must be greater than 0");
    }

    if (options.timeoutMs < 1) {
      throw new Error("timeoutMs must be greater than 0");
    }

    if (options.failureThreshold < 1) {
      throw new Error("failureThreshold must be greater than 0");
    }
  }

  start(): void {
    if (this.timer) return;

    void this.checkAll();

    this.timer = setInterval(() => {
      void this.checkAll();
    }, this.options.intervalMs);
  }

  stop(): void {
    if (!this.timer) return;

    clearInterval(this.timer);
    this.timer = null;
  }

  async checkAll(): Promise<void> {
    if (this.running) return;

    this.running = true;

    try {
      const targets = await this.options.registry.listHealthCheckTargets();
      const results = await Promise.all(
        targets.map((target) => this.checkAndUpdateTarget(target)),
      );

      this.logRunStatus(results);
    } catch (error) {
      console.error("Health check error:", error);
    } finally {
      this.running = false;
    }
  }

  private async checkAndUpdateTarget(
    target: HealthCheckTarget,
  ): Promise<HealthCheckRunResult> {
    const healthy = await this.checkTarget(target);
    const checkedAt = new Date();
    const failureCount = healthy ? 0 : target.failureCount + 1;

    await this.options.registry.updateLocationHealth(
      target.id,
      {
        healthy,
        checkedAt,
      },
      this.options.failureThreshold,
    );

    return {
      target,
      healthy,
      checkedAt,
      failureCount,
    };
  }

  private async checkTarget(target: HealthCheckTarget): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = net.createConnection({
        host: target.ip,
        port: target.port,
      });
      let responseBuffer = "";
      let settled = false;

      const settle = (healthy: boolean): void => {
        if (settled) return;

        settled = true;
        socket.destroy();
        resolve(healthy);
      };

      socket.setTimeout(this.options.timeoutMs);

      socket.once("connect", () => {
        socket.write(this.buildHealthCheckRequest(target));
      });

      socket.on("data", (chunk) => {
        responseBuffer += chunk.toString("ascii");

        const statusLineEnd = responseBuffer.indexOf("\r\n");
        if (statusLineEnd === -1) return;

        const statusLine = responseBuffer.slice(0, statusLineEnd);
        const statusCode = this.parseStatusCode(statusLine);

        settle(statusCode !== null && statusCode >= 200 && statusCode < 300);
      });

      socket.once("timeout", () => {
        settle(false);
      });

      socket.once("error", () => {
        settle(false);
      });

      socket.once("end", () => {
        settle(false);
      });
    });
  }

  private buildHealthCheckRequest(target: HealthCheckTarget): string {
    return [
      `GET ${HEALTH_CHECK_PATH} HTTP/1.1`,
      `Host: ${this.buildHostHeader(target)}`,
      "Connection: close",
      "",
      "",
    ].join("\r\n");
  }

  private buildHostHeader(target: HealthCheckTarget): string {
    const host = net.isIPv6(target.ip) ? `[${target.ip}]` : target.ip;

    return `${host}:${target.port}`;
  }

  private parseStatusCode(statusLine: string): number | null {
    const match = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\b/.exec(statusLine);

    return match ? Number(match[1]) : null;
  }

  private logRunStatus(results: HealthCheckRunResult[]): void {
    const healthyServers = results.filter((result) => result.healthy).length;
    const unhealthyResults = results.filter((result) => !result.healthy);
    const totalServers = results.length;
    const status = this.getRunStatus(healthyServers, totalServers);

    console.log("[HealthCheck] Status:", {
      status,
      healthyServers,
      unhealthyServers: unhealthyResults.length,
      totalServers,
      checkedAt: new Date().toISOString(),
    });

    for (const result of unhealthyResults) {
      console.warn("[HealthCheck] Unhealthy server:", {
        ip: result.target.ip,
        port: result.target.port,
        status: "unhealthy",
        failureCount: result.failureCount,
        failureThreshold: this.options.failureThreshold,
        checkedAt: result.checkedAt.toISOString(),
      });
    }
  }

  private getRunStatus(
    healthyServers: number,
    totalServers: number,
  ): HealthCheckRunStatus {
    if (totalServers === 0) return "no-targets";
    if (healthyServers === 0) return "unhealthy";
    if (healthyServers < totalServers) return "degraded";

    return "healthy";
  }
}
