import {
  Injectable,
  Logger,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { Client } from 'ldapts';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { SignupService } from './signup.service';
import { SessionService } from '../../session/session.service';
import { GroupRepo } from '@docmost/db/repos/group/group.repo';
import { GroupUserRepo } from '@docmost/db/repos/group/group-user.repo';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { InjectKysely } from 'nestjs-kysely';
import { nanoIdGen } from '../../../common/helpers';
import { UserRole } from '../../../common/helpers/types/permission';
import { LdapLoginDto } from '../dto/ldap-login.dto';

interface LdapUserInfo {
  username: string;
  email: string;
  displayName: string;
  dn: string;
  groups: string[]; // CN of memberOf groups
  department?: string;
  title?: string;
  phone?: string;
  company?: string;
}

export interface LdapDirectoryUser {
  username: string;
  email: string;
  displayName: string;
  distinguishedName: string;
  department?: string;
  title?: string;
  phone?: string;
  company?: string;
  groups: string[];
}

@Injectable()
export class LdapService {
  private readonly logger = new Logger(LdapService.name);

  constructor(
    private readonly environmentService: EnvironmentService,
    private readonly userRepo: UserRepo,
    private readonly signupService: SignupService,
    private readonly sessionService: SessionService,
    private readonly groupRepo: GroupRepo,
    private readonly groupUserRepo: GroupUserRepo,
    private readonly workspaceRepo: WorkspaceRepo,
    @InjectKysely() private readonly db: KyselyDB,
  ) {}

  get isEnabled(): boolean {
    return (
      process.env.ENABLE_LDAP === 'true' && !!process.env.LDAP_SERVER_URI
    );
  }

  private getConfig() {
    return {
      url: process.env.LDAP_SERVER_URI || '',
      bindDn: process.env.LDAP_BIND_DN || '',
      bindPassword: process.env.LDAP_BIND_PASSWORD || '',
      searchBase:
        process.env.LDAP_USER_SEARCH_BASE ||
        process.env.LDAP_SEARCH_BASE ||
        '',
      usernameAttr: process.env.LDAP_USERNAME_ATTR || 'sAMAccountName',
      mailAttr: process.env.LDAP_MAIL_ATTR || 'mail',
      displayNameAttr: process.env.LDAP_DISPLAY_NAME_ATTR || 'displayName',
      groupsAttr: process.env.LDAP_GROUPS_ATTR || 'memberOf',
      departmentAttr: process.env.LDAP_DEPARTMENT_ATTR || 'department',
      titleAttr: process.env.LDAP_TITLE_ATTR || 'title',
      phoneAttr: process.env.LDAP_PHONE_ATTR || 'telephoneNumber',
      companyAttr: process.env.LDAP_COMPANY_ATTR || 'company',
      defaultMailDomain: process.env.LDAP_DEFAULT_MAIL_DOMAIN || '',
      searchFilter: process.env.LDAP_SEARCH_FILTER || '',
      useTls: process.env.LDAP_USE_TLS === 'true',
      tlsRejectUnauthorized:
        process.env.LDAP_TLS_REJECT_UNAUTHORIZED !== 'false',
    };
  }

  async searchDirectoryUsers(
    query: string,
    limit = 20,
  ): Promise<LdapDirectoryUser[]> {
    const config = this.getConfig();
    if (!this.isEnabled || !config.searchBase) {
      throw new BadRequestException('LDAP is not configured');
    }

    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 2) {
      throw new BadRequestException('LDAP search requires at least 2 characters');
    }

    const escapedQuery = this.escapeLdapFilter(normalizedQuery);
    const baseFilter = `(|(${config.usernameAttr}=*${escapedQuery}*)(${config.mailAttr}=*${escapedQuery}*)(${config.displayNameAttr}=*${escapedQuery}*))`;
    const filter = config.searchFilter
      ? `(&${baseFilter}${config.searchFilter})`
      : baseFilter;

    const entries = await this.searchDirectory(filter, Math.min(limit, 50));
    return entries.map((entry) => this.mapDirectoryEntry(entry, config));
  }

  async provisionDirectoryUser(opts: {
    username: string;
    workspaceId: string;
    role?: UserRole;
    groupIds?: string[];
  }) {
    const role = opts.role || UserRole.MEMBER;
    if (role === UserRole.OWNER) {
      throw new BadRequestException('LDAP members cannot be provisioned as owner');
    }

    const config = this.getConfig();
    const escapedUsername = this.escapeLdapFilter(opts.username.trim());
    const entries = await this.searchDirectory(
      `(${config.usernameAttr}=${escapedUsername})`,
      1,
    );

    if (entries.length === 0) {
      throw new BadRequestException('LDAP user not found');
    }

    const ldapUser = this.mapDirectoryEntry(entries[0], config);
    let user = await this.userRepo.findByLdapUsername(
      ldapUser.username,
      opts.workspaceId,
    );
    if (!user) {
      user = await this.userRepo.findByEmail(ldapUser.email, opts.workspaceId);
    }
    const settings = this.buildLdapIdentitySettings(user?.settings, ldapUser);

    let created = false;
    if (!user) {
      user = await this.userRepo.insertUser({
        name: ldapUser.displayName,
        email: ldapUser.email,
        password: nanoIdGen(32),
        role,
        workspaceId: opts.workspaceId,
        emailVerifiedAt: new Date(),
        hasGeneratedPassword: true,
        settings,
      });
      await this.groupUserRepo.addUserToDefaultGroup(user.id, opts.workspaceId);
      created = true;
      this.logger.log(`Provisioned DocMost LDAP user: ${ldapUser.email}`);
    } else {
      await this.userRepo.updateUser(
        {
          name: ldapUser.displayName,
          email: ldapUser.email,
          role,
          settings,
        },
        user.id,
        opts.workspaceId,
      );
    }

    await this.addUserToSelectedGroups(user.id, opts.workspaceId, opts.groupIds);
    return { user, created, ldapUser };
  }

  private async searchDirectory(filter: string, sizeLimit: number) {
    const config = this.getConfig();
    if (!config.url || !config.bindDn || !config.bindPassword) {
      throw new BadRequestException('LDAP is not configured');
    }

    const tlsOptions = config.useTls
      ? { rejectUnauthorized: config.tlsRejectUnauthorized }
      : undefined;

    const client = new Client({
      url: config.url,
      timeout: 10000,
      connectTimeout: 10000,
      tlsOptions,
    });

    try {
      await client.bind(config.bindDn, config.bindPassword);
      const { searchEntries } = await client.search(config.searchBase, {
        filter,
        scope: 'sub',
        sizeLimit,
        attributes: this.directoryAttributes(config),
      });
      return searchEntries;
    } finally {
      await client.unbind().catch(() => {});
    }
  }

  /**
   * Authenticate user against LDAP.
   * 1. Bind with service account
   * 2. Search for user by username
   * 3. Bind as user to verify password
   * 4. Extract group memberships
   */
  async authenticate(dto: LdapLoginDto): Promise<LdapUserInfo> {
    const config = this.getConfig();
    if (!config.url) {
      throw new BadRequestException('LDAP is not configured');
    }

    const tlsOptions = config.useTls
      ? { rejectUnauthorized: config.tlsRejectUnauthorized }
      : undefined;

    const client = new Client({
      url: config.url,
      timeout: 10000,
      connectTimeout: 10000,
      tlsOptions,
    });

    try {
      // Step 1: Bind with service account
      await client.bind(config.bindDn, config.bindPassword);

      // Step 2: Search for user
      const escapedUsername = this.escapeLdapFilter(dto.username);
      let filter = `(${config.usernameAttr}=${escapedUsername})`;
      if (config.searchFilter) {
        filter = `(&${filter}${config.searchFilter})`;
      }

      const { searchEntries } = await client.search(config.searchBase, {
        filter,
        scope: 'sub',
        attributes: this.directoryAttributes(config),
      });

      if (searchEntries.length === 0) {
        throw new UnauthorizedException('User not found in LDAP');
      }

      const entry = searchEntries[0];
      const userDn = entry.dn;

      // Step 3: Bind as user to verify password
      const userClient = new Client({
        url: config.url,
        timeout: 10000,
        connectTimeout: 10000,
        tlsOptions,
      });

      try {
        await userClient.bind(userDn, dto.password);
      } catch {
        throw new UnauthorizedException('Invalid LDAP password');
      } finally {
        await userClient.unbind().catch(() => {});
      }

      // Step 4: Extract user info + groups
      const getAttr = (attr: string): string => {
        const val = entry[attr];
        if (Array.isArray(val)) return val[0]?.toString() || '';
        return val?.toString() || '';
      };

      const groupDns = entry[config.groupsAttr];
      const groups: string[] = [];
      if (groupDns) {
        const dns = Array.isArray(groupDns) ? groupDns : [groupDns];
        for (const gdn of dns) {
          const cn = this.extractCnFromDn(gdn.toString());
          if (cn) groups.push(cn);
        }
      }

      return {
        username:
          getAttr(config.usernameAttr) || dto.username,
        email: this.resolveDirectoryEmail(
          getAttr(config.mailAttr),
          dto.username,
          config.defaultMailDomain,
        ),
        displayName:
          getAttr(config.displayNameAttr) ||
          getAttr('cn') ||
          dto.username,
        dn: userDn,
        groups,
        department: getAttr(config.departmentAttr),
        title: getAttr(config.titleAttr),
        phone: getAttr(config.phoneAttr),
        company: getAttr(config.companyAttr),
      };
    } finally {
      await client.unbind().catch(() => {});
    }
  }

  /**
   * Login flow: LDAP auth → create/update user in DocMost → sync groups → return session token
   */
  async login(
    dto: LdapLoginDto,
    workspaceId: string,
  ): Promise<string> {
    const ldapUser = await this.authenticate(dto);
    this.logger.log(
      `LDAP auth OK: ${ldapUser.username} (${ldapUser.email}), groups: [${ldapUser.groups.join(', ')}]`,
    );

    // sAMAccountName is the stable LDAP identity; mail is only secondary.
    let user = await this.userRepo.findByLdapUsername(
      ldapUser.username,
      workspaceId,
    );
    if (!user) {
      user = await this.userRepo.findByEmail(ldapUser.email, workspaceId);
    }

    if (!user) {
      // Auto-create user with random password (LDAP users don't use local password)
      const randomPassword = nanoIdGen(32);
      const ldapDirectoryUser = this.toDirectoryUser(ldapUser);
      user = await this.signupService.signup(
        {
          name: ldapUser.displayName,
          email: ldapUser.email,
          password: randomPassword,
        },
        workspaceId,
      );
      await this.userRepo.updateUser(
        {
          settings: this.buildLdapIdentitySettings(null, ldapDirectoryUser),
          hasGeneratedPassword: true,
        },
        user.id,
        workspaceId,
      );
      this.logger.log(`Created DocMost user for LDAP: ${ldapUser.email}`);
    } else {
      // Update display name if changed
      await this.userRepo.updateUser(
        {
          name: ldapUser.displayName,
          email: ldapUser.email,
          settings: this.buildLdapIdentitySettings(
            user.settings,
            this.toDirectoryUser(ldapUser),
          ),
        },
        user.id,
        workspaceId,
      );
      // Update last login
      await this.userRepo.updateLastLogin(user.id, workspaceId);
    }

    // Sync LDAP groups → DocMost groups
    await this.syncGroups(user.id, workspaceId, ldapUser.groups);

    // Create session and return JWT token
    // Need to reload user with workspaceId set
    user = await this.userRepo.findById(user.id, workspaceId);
    return this.sessionService.createSessionAndToken(user);
  }

  /**
   * Sync LDAP group memberships to DocMost groups.
   * - Create groups that don't exist
   * - Add user to groups they belong to in LDAP
   * - Remove user from groups they left in LDAP
   */
  private async syncGroups(
    userId: string,
    workspaceId: string,
    ldapGroupNames: string[],
  ): Promise<void> {
    if (ldapGroupNames.length === 0) return;

    try {
      // Get all existing groups in workspace
      const existingGroups = await this.db
        .selectFrom('groups')
        .select(['id', 'name'])
        .where('workspaceId', '=', workspaceId)
        .where('deletedAt', 'is', null)
        .execute();

      const groupMap = new Map(existingGroups.map((g) => [g.name, g.id]));

      // Create missing groups
      for (const groupName of ldapGroupNames) {
        if (!groupMap.has(groupName)) {
          const newGroup = await this.db
            .insertInto('groups')
            .values({
              name: groupName,
              workspaceId,
            })
            .returning(['id', 'name'])
            .executeTakeFirst();

          if (newGroup) {
            groupMap.set(newGroup.name, newGroup.id);
            this.logger.log(`Created group '${groupName}' from LDAP`);
          }
        }
      }

      // Get user's current group memberships
      const currentMemberships = await this.db
        .selectFrom('groupUsers')
        .innerJoin('groups', 'groups.id', 'groupUsers.groupId')
        .select(['groupUsers.groupId', 'groups.name'])
        .where('groupUsers.userId', '=', userId)
        .where('groups.workspaceId', '=', workspaceId)
        .where('groups.deletedAt', 'is', null)
        .execute();

      const currentGroupNames = new Set(currentMemberships.map((m) => m.name));
      const targetGroupNames = new Set(ldapGroupNames);

      // Add to new groups
      for (const groupName of targetGroupNames) {
        if (!currentGroupNames.has(groupName)) {
          const groupId = groupMap.get(groupName);
          if (groupId) {
            await this.db
              .insertInto('groupUsers')
              .values({ userId, groupId })
              .onConflict((oc) => oc.doNothing())
              .execute();
            this.logger.debug(`Added user to group '${groupName}'`);
          }
        }
      }

      // Remove from old groups (LDAP is source of truth)
      // Skip default group (is_default=true)
      for (const membership of currentMemberships) {
        if (!targetGroupNames.has(membership.name)) {
          // Check if it's the default group — don't remove from default
          const group = existingGroups.find(
            (g) => g.id === membership.groupId,
          );
          if (group) {
            const isDefault = await this.db
              .selectFrom('groups')
              .select('isDefault')
              .where('id', '=', membership.groupId)
              .executeTakeFirst();

            if (!isDefault?.isDefault) {
              await this.db
                .deleteFrom('groupUsers')
                .where('userId', '=', userId)
                .where('groupId', '=', membership.groupId)
                .execute();
              this.logger.debug(
                `Removed user from group '${membership.name}' (left LDAP group)`,
              );
            }
          }
        }
      }
    } catch (err: any) {
      this.logger.error(`Group sync failed for user ${userId}: ${err.message}`);
      // Non-fatal: user can still log in even if group sync fails
    }
  }

  private directoryAttributes(config: ReturnType<LdapService['getConfig']>) {
    return [
      'dn',
      'cn',
      config.usernameAttr,
      config.mailAttr,
      config.displayNameAttr,
      config.groupsAttr,
      config.departmentAttr,
      config.titleAttr,
      config.phoneAttr,
      config.companyAttr,
    ];
  }

  private mapDirectoryEntry(
    entry: Record<string, any>,
    config: ReturnType<LdapService['getConfig']>,
  ): LdapDirectoryUser {
    const getAttr = (attr: string): string => {
      const val = entry[attr];
      if (Array.isArray(val)) return val[0]?.toString() || '';
      return val?.toString() || '';
    };

    const groupDns = entry[config.groupsAttr];
    const groups: string[] = [];
    if (groupDns) {
      const dns = Array.isArray(groupDns) ? groupDns : [groupDns];
      for (const gdn of dns) {
        const cn = this.extractCnFromDn(gdn.toString());
        if (cn) groups.push(cn);
      }
    }

    const username = getAttr(config.usernameAttr);
    return {
      username,
      email: this.resolveDirectoryEmail(
        getAttr(config.mailAttr),
        username,
        config.defaultMailDomain,
      ),
      displayName: getAttr(config.displayNameAttr) || getAttr('cn') || username,
      distinguishedName: entry.dn?.toString() || '',
      department: getAttr(config.departmentAttr),
      title: getAttr(config.titleAttr),
      phone: getAttr(config.phoneAttr),
      company: getAttr(config.companyAttr),
      groups,
    };
  }

  private toDirectoryUser(ldapUser: LdapUserInfo): LdapDirectoryUser {
    return {
      username: ldapUser.username,
      email: ldapUser.email,
      displayName: ldapUser.displayName,
      distinguishedName: ldapUser.dn,
      department: ldapUser.department,
      title: ldapUser.title,
      phone: ldapUser.phone,
      company: ldapUser.company,
      groups: ldapUser.groups,
    };
  }

  private buildLdapIdentitySettings(
    currentSettings: unknown,
    ldapUser: LdapDirectoryUser,
  ) {
    const settings =
      currentSettings && typeof currentSettings === 'object'
        ? { ...(currentSettings as Record<string, any>) }
        : {};

    return {
      ...settings,
      identity: {
        ...(settings.identity || {}),
        provider: 'ldap',
        ldap: {
          username: ldapUser.username,
          distinguishedName: ldapUser.distinguishedName,
          department: ldapUser.department,
          title: ldapUser.title,
          phone: ldapUser.phone,
          company: ldapUser.company,
          groups: ldapUser.groups,
          syncedAt: new Date().toISOString(),
        },
      },
    };
  }

  private resolveDirectoryEmail(
    email: string,
    username: string,
    defaultMailDomain: string,
  ) {
    if (email) return email;
    if (defaultMailDomain) return `${username}@${defaultMailDomain}`;
    throw new BadRequestException(
      'LDAP user has no mail attribute and LDAP_DEFAULT_MAIL_DOMAIN is not configured',
    );
  }

  private async addUserToSelectedGroups(
    userId: string,
    workspaceId: string,
    groupIds?: string[],
  ) {
    if (!groupIds?.length) return;

    const groups = await this.db
      .selectFrom('groups')
      .select(['id'])
      .where('workspaceId', '=', workspaceId)
      .where('id', 'in', groupIds)
      .where('deletedAt', 'is', null)
      .execute();

    if (groups.length !== groupIds.length) {
      throw new BadRequestException('One or more groups were not found');
    }

    await this.db
      .insertInto('groupUsers')
      .values(groups.map((group) => ({ userId, groupId: group.id })))
      .onConflict((oc) => oc.columns(['userId', 'groupId']).doNothing())
      .execute();
  }

  /** Escape special chars for LDAP search filter (RFC 4515) */
  private escapeLdapFilter(str: string): string {
    return str.replace(/[\\*()\\x00]/g, (c) => {
      return '\\' + c.charCodeAt(0).toString(16).padStart(2, '0');
    });
  }

  /** Extract CN from a DN like "CN=GroupName,OU=Groups,DC=example,DC=com" */
  private extractCnFromDn(dn: string): string | null {
    for (const part of dn.split(',')) {
      const trimmed = part.trim();
      if (trimmed.toUpperCase().startsWith('CN=')) {
        return trimmed.substring(3);
      }
    }
    return null;
  }
}
