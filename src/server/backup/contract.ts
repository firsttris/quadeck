import type { BackupPlan, BackupSizes, BackupState, BackupSuggestion, ClientAction, ClientChangedBy, FolderListing, LsEntry, TargetConfig, TargetState } from '~/shared/backup'
import type { AgentKind, AgentReply, ClientInventory } from '~/shared/backup-agent'
import type { ClientLink, ClientPlan } from '~/shared/backup-client'
import type { CaFor } from './links'

export interface BackupAdmin {
  backupState(refresh?: boolean): Promise<BackupState>
  backupSuggest(): Promise<BackupSuggestion>
  backupSizes(paths: string[], excludes: string[]): Promise<BackupSizes>
  /** Folder names for the setup's folder browser; `compare`: which of these paths are on the same disk. */
  backupDirs(path: string, compare: string[]): Promise<FolderListing>
  backupLs(snapshot: string, dir: string): Promise<LsEntry[]>
  targetState(refresh?: boolean): Promise<TargetState>
}

/** Quadeck's own data: desktop, settings, users of the app (web app) and the histories of files and changes (helper). */
export const OWN_DATA = ['/var/lib/quadeck', '/var/lib/quadeck-helper']

/** Writes and reads of backed-up content; the caller has checked the unlock. */
export interface BackupBackend extends BackupAdmin {
  saveBackupPlan(plan: BackupPlan, secrets: Record<string, string>): Promise<BackupState>
  disableBackup(): Promise<BackupState>
  backupPassword(): Promise<string>
  startBackup(kind: 'backup' | 'check'): Promise<void>
  backupDump(snapshot: string, path: string): Promise<Response>
  /** Stores the target and returns its Quadlet (written by the caller through the Quadlet backend). */
  saveTarget(config: TargetConfig): Promise<string>
  clearTarget(): Promise<void>
  addClient(name: string, warnDays: number | undefined): Promise<{ password: string }>
  updateClient(name: string, change: { warnDays?: number | null; disabled?: boolean }): Promise<TargetState>
  renewClient(name: string): Promise<{ password: string }>
  removeClient(name: string, deleteData: boolean): Promise<TargetState>
  /** `by`: the Backups page (default) or `quadeck backup client plan set`. */
  setClientPlan(name: string, plan: ClientPlan, by?: Exclude<ClientChangedBy, 'client'>): Promise<TargetState>
  /** Something for the client to do with its next poll (within about 10 minutes). */
  clientAction(name: string, action: ClientAction): Promise<TargetState>
  /** A setup link (30 minutes) for the client's install/update script. */
  /** `caFor`: Caddy's local CA when Caddy serves that URL with it (the command checks it, the script brings it along). */
  clientLink(name: string, quadeckUrl: string, caFor?: CaFor): Promise<ClientLink>
  /**
   * The script behind a link, with a fresh access password and agent token. The link stays good
   * (same access and token again) until it expires or the client it set up talks to Quadeck.
   */
  redeemClientLink(token: string): Promise<string | undefined>
  /** A request of the client's `quadeck-backup`, authorised by its token (see AgentKind). */
  clientAgent(name: string, token: string, kind: AgentKind, body: string): Promise<AgentReply>
  /** The folders the client last reported, for the folder browser. */
  clientInventory(name: string): Promise<ClientInventory | null>
}
