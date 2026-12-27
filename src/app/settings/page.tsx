import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { NotificationSettingsPanel } from "@/components/settings/notification-settings-panel";
import { ProtectPanel } from "@/components/settings/protect-panel";
import { RuntimeConfigPanel } from "@/components/settings/runtime-config-panel";
import { ServerAdminPanel } from "@/components/settings/server-admin-panel";
import { TotpSetupPanel } from "@/components/settings/totp-setup-panel";
import { UsersAdminPanel } from "@/components/settings/users-admin-panel";
import { getProtectStatusAction } from "@/app/actions/protect";
import { getDomains } from "@/lib/dashboard-data";
import { getNotificationPublicStatus } from "@/lib/notifications/status";
import { getCheckMode } from "@/lib/config";
import {
  DEFAULT_ALLOWLISTS,
  getCachedAllowlists,
} from "@/lib/runtime-allowlists";
import { DEFAULT_OPS, getCachedOps } from "@/lib/runtime-ops";
import {
  DEFAULT_THRESHOLDS,
  ensureRuntimeConfig,
  getRuntimeConfigSnapshot,
} from "@/lib/runtime-config";
import { listServersSshStatus } from "@/lib/servers-ssh";
import { getSessionUser } from "@/lib/auth/session";
import {
  getUserRole,
  isTotpRequired,
  listAuthUsers,
  roleCanManageUsers,
  roleCanWriteSettings,
  syncEnvUsersToDb,
} from "@/lib/auth/users";

export default async function SettingsPage() {
  let domains: Awaited<ReturnType<typeof getDomains>> = [];
  let serverRows: Awaited<ReturnType<typeof listServersSshStatus>> = [];
  try {
    domains = await getDomains();
    serverRows = await listServersSshStatus();
  } catch {
    /* empty */
  }

  await ensureRuntimeConfig().catch(() => null);
  const runtime = getRuntimeConfigSnapshot();

  const sessionUser = await getSessionUser();
  await syncEnvUsersToDb().catch(() => null);
  const role = sessionUser ? await getUserRole(sessionUser) : "viewer";
  const totpEnabled = sessionUser
    ? await isTotpRequired(sessionUser).catch(() => false)
    : false;
  const canManageUsers = Boolean(sessionUser && roleCanManageUsers(role));
  const users = canManageUsers ? await listAuthUsers().catch(() => []) : [];

  const [notificationStatus, protect] = await Promise.all([
    getNotificationPublicStatus().catch(() => ({
      telegram: false,
      discord: false,
      email: false,
      telegramChatId: null,
      smtpHost: null,
      smtpTo: null,
      hasDiscordWebhook: false,
    })),
    getProtectStatusAction().catch(() => ({
      autoBlockEnabled: false,
      backupTriggerEnabled: false,
      backupTriggerCommand: null,
      coolifyRedeployConfigured: false,
      coolifyApiUrl: null,
    })),
  ]);

  const checkMode = getCheckMode();
  const sshHost = null;
  const canWrite = roleCanWriteSettings(role);
  if (!canWrite) {
    serverRows = serverRows.map((s) => ({
      ...s,
      backupTriggerCommand: null,
    }));
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Einstellungen</h1>

      {!canWrite && (
        <p className="text-sm text-amber-400 rounded-lg border border-amber-900/50 bg-amber-950/30 px-3 py-2">
          Rolle <span className="font-mono">{role}</span> — nur Lesen. Änderungen
          speichern Admins/Operators.
        </p>
      )}

      {sessionUser && (
        <div id="security-2fa">
          <CollapsibleCard
            id="settings-2fa"
            title="Sicherheit · 2FA"
            summary={totpEnabled ? "aktiv" : "nicht eingerichtet"}
          >
            <TotpSetupPanel username={sessionUser} totpEnabled={totpEnabled} />
          </CollapsibleCard>
        </div>
      )}

      <div id="users">
        <CollapsibleCard
          id="settings-users"
          title="Benutzer & Rollen"
          summary={`${users.length} Benutzer`}
        >
          <UsersAdminPanel
            users={users}
            currentUser={sessionUser ?? ""}
            canManage={canManageUsers}
          />
        </CollapsibleCard>
      </div>

      <div id="protect">
        <CollapsibleCard id="settings-protect" title="Schutz">
          <ProtectPanel
            autoBlockEnabled={protect.autoBlockEnabled}
            backupTriggerEnabled={protect.backupTriggerEnabled}
            backupTriggerCommand={protect.backupTriggerCommand}
            coolifyRedeployConfigured={protect.coolifyRedeployConfigured}
            coolifyApiUrl={protect.coolifyApiUrl}
            checkMode={checkMode}
          />
        </CollapsibleCard>
      </div>

      <div id="servers">
        <CollapsibleCard
          id="settings-servers"
          title="Server"
          summary={`${serverRows.length} Server`}
        >
          <ServerAdminPanel
            servers={serverRows}
            sshHost={sshHost}
            checkMode={checkMode}
          />
        </CollapsibleCard>
      </div>

      <div id="runtime">
        <CollapsibleCard
          id="settings-runtime"
          title="Schwellen, Trusted IPs, Allowlists & Ops"
          summary="Schwellen · Trust · Ops"
        >
          <RuntimeConfigPanel
            thresholds={runtime.thresholds ?? { ...DEFAULT_THRESHOLDS }}
            trusted={runtime.trusted}
            allowlists={getCachedAllowlists() ?? { ...DEFAULT_ALLOWLISTS }}
            ops={getCachedOps() ?? { ...DEFAULT_OPS }}
          />
        </CollapsibleCard>
      </div>

      <CollapsibleCard
        id="settings-domains"
        title="Überwachte Domains"
        summary={`${domains.length} Domains`}
      >
        <ul className="space-y-2 text-sm">
          {domains.map((d) => (
            <li key={d.id} className="flex gap-4">
              <span className="font-medium">{d.domain}</span>
              <span className="text-zinc-500">
                HTTP {d.checkHttp ? "✓" : "—"} / HTTPS {d.checkHttps ? "✓" : "—"}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-zinc-500 mt-4">
          Domains werden per Seed und DB verwaltet. CRUD-API kann später ergänzt
          werden.
        </p>
      </CollapsibleCard>

      <CollapsibleCard
        id="settings-notifications"
        title="Benachrichtigungen"
        summary="Telegram · Discord · E-Mail"
      >
        <NotificationSettingsPanel status={notificationStatus} />
      </CollapsibleCard>

      <CollapsibleCard
        id="settings-observation"
        title="Beobachtung & Historie"
        summary="Fenster · Historie · ENV"
        contentClassName="text-sm text-zinc-400 space-y-2"
      >
        <p>
          <strong className="text-zinc-200">Rollierendes Fenster:</strong>{" "}
          unter{" "}
          <a href="#runtime" className="text-sky-400 underline">
            Ops
          </a>{" "}
          (Beobachtungsfenster / Incident) — Standard 24h für IOC-Log-Grep.
        </p>
        <p>
          <strong className="text-zinc-200">Historie:</strong>{" "}
          <a href="/history" className="text-sky-400 underline">
            /history
          </a>{" "}
          — Checks, Änderungen und Alerts nach Zeitraum filtern; Point-in-time
          zeigt letzten Stand pro Modul.
        </p>
        <p>
          API: <code className="text-zinc-300">GET /api/history?from=&to=&module=</code>
        </p>
        <p className="text-xs pt-2 border-t border-zinc-800">
          Nur noch Deploy-Runtime in ENV:{" "}
          <code className="text-zinc-300">DATABASE_URL</code>,{" "}
          <code className="text-zinc-300">CRON_SECRET</code>,{" "}
          <code className="text-zinc-300">CHECK_MODE</code>,{" "}
          <code className="text-zinc-300">AUTH_*</code>,{" "}
          <code className="text-zinc-300">API_SECRET</code>,{" "}
          <code className="text-zinc-300">APP_URL</code>. Ops/Schwellen/Allowlists
          in der DB.
        </p>
      </CollapsibleCard>

      <CollapsibleCard
        id="settings-intervals"
        title="Intervalle (Coolify Scheduled Tasks)"
        summary="15m · 60m · täglich"
        contentClassName="text-sm font-mono text-zinc-400 space-y-1"
      >
        <p>15 min → GET /api/cron/server</p>
        <p>60 min → GET /api/cron/security</p>
        <p>09:00 → GET /api/cron/daily-report</p>
      </CollapsibleCard>
    </div>
  );
}
