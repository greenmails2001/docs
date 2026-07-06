import { UserRole } from '../../../common/helpers/types/permission';

const mockSearch = jest.fn();
const mockBind = jest.fn();
const mockUnbind = jest.fn();

jest.mock('../../../common/helpers', () => ({
  nanoIdGen: jest.fn(() => 'generated-password'),
}));

jest.mock('@docmost/db/repos/user/user.repo', () => ({
  UserRepo: class UserRepo {},
}));

jest.mock('./signup.service', () => ({
  SignupService: class SignupService {},
}));

jest.mock('../../session/session.service', () => ({
  SessionService: class SessionService {},
}));

jest.mock('@docmost/db/repos/group/group.repo', () => ({
  GroupRepo: class GroupRepo {},
}));

jest.mock('@docmost/db/repos/group/group-user.repo', () => ({
  GroupUserRepo: class GroupUserRepo {},
}));

jest.mock('@docmost/db/repos/workspace/workspace.repo', () => ({
  WorkspaceRepo: class WorkspaceRepo {},
}));

jest.mock('ldapts', () => ({
  Client: jest.fn().mockImplementation(() => ({
    bind: mockBind,
    search: mockSearch,
    unbind: mockUnbind,
  })),
}));

const { LdapService } = require('./ldap.service');

describe('LdapService directory provisioning', () => {
  const workspaceId = 'workspace-1';
  const ldapEntry = {
    dn: 'CN=Nguyen Van A,OU=Users,DC=hbcg,DC=vn',
    sAMAccountName: 'nguyen.van.a',
    mail: 'nguyen.van.a@hbcg.vn',
    displayName: 'Nguyen Van A',
    department: 'IT',
    title: 'System Analyst',
    telephoneNumber: '0909000000',
    company: 'Hoa Binh Corporation',
    memberOf: ['CN=DocMostUsers,OU=Groups,DC=hbcg,DC=vn'],
  };

  const userRepo = {
    findByEmail: jest.fn(),
    findByLdapUsername: jest.fn(),
    insertUser: jest.fn(),
    updateUser: jest.fn(),
    findById: jest.fn(),
  };
  const groupUserRepo = {
    addUserToDefaultGroup: jest.fn(),
  };
  const db = {
    selectFrom: jest.fn(),
    insertInto: jest.fn(),
  };

  const service = new LdapService(
    {} as any,
    userRepo as any,
    {} as any,
    {} as any,
    {} as any,
    groupUserRepo as any,
    {} as any,
    db as any,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.ENABLE_LDAP = 'true';
    process.env.LDAP_SERVER_URI = 'ldap://ad.example.test:389';
    process.env.LDAP_BIND_DN = 'CN=service,DC=hbcg,DC=vn';
    process.env.LDAP_BIND_PASSWORD = 'secret';
    process.env.LDAP_SEARCH_BASE = 'DC=hbcg,DC=vn';
    process.env.LDAP_DEFAULT_MAIL_DOMAIN = 'hbcg.vn';
    mockBind.mockResolvedValue(undefined);
    mockUnbind.mockResolvedValue(undefined);
    mockSearch.mockResolvedValue({ searchEntries: [ldapEntry] });
  });

  it('searches LDAP users with AD profile fields for member selection', async () => {
    await expect(service.searchDirectoryUsers('nguyen', 10)).resolves.toEqual([
      {
        username: 'nguyen.van.a',
        email: 'nguyen.van.a@hbcg.vn',
        displayName: 'Nguyen Van A',
        distinguishedName: 'CN=Nguyen Van A,OU=Users,DC=hbcg,DC=vn',
        department: 'IT',
        title: 'System Analyst',
        phone: '0909000000',
        company: 'Hoa Binh Corporation',
        groups: ['DocMostUsers'],
      },
    ]);

    expect(mockSearch).toHaveBeenCalledWith(
      'DC=hbcg,DC=vn',
      expect.objectContaining({
        filter: expect.stringContaining('nguyen'),
        scope: 'sub',
      }),
    );
  });

  it('provisions a selected LDAP user and stores AD identity metadata', async () => {
    userRepo.findByLdapUsername.mockResolvedValueOnce(null);
    userRepo.findByEmail.mockResolvedValueOnce(null);
    userRepo.insertUser.mockResolvedValueOnce({
      id: 'user-1',
      email: ldapEntry.mail,
      name: ldapEntry.displayName,
      role: UserRole.MEMBER,
      workspaceId,
    });

    await service.provisionDirectoryUser({
      username: 'nguyen.van.a',
      workspaceId,
      role: UserRole.MEMBER,
    });

    expect(userRepo.findByLdapUsername).toHaveBeenCalledWith(
      'nguyen.van.a',
      workspaceId,
    );
    expect(userRepo.insertUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'nguyen.van.a@hbcg.vn',
        name: 'Nguyen Van A',
        role: UserRole.MEMBER,
        workspaceId,
        emailVerifiedAt: expect.any(Date),
        hasGeneratedPassword: true,
        settings: {
          identity: {
            provider: 'ldap',
            ldap: expect.objectContaining({
              username: 'nguyen.van.a',
              distinguishedName: 'CN=Nguyen Van A,OU=Users,DC=hbcg,DC=vn',
              department: 'IT',
              title: 'System Analyst',
              phone: '0909000000',
              company: 'Hoa Binh Corporation',
              groups: ['DocMostUsers'],
            }),
          },
        },
      }),
    );
    expect(groupUserRepo.addUserToDefaultGroup).toHaveBeenCalledWith(
      'user-1',
      workspaceId,
    );
  });

  it('matches existing LDAP users by sAMAccountName before email', async () => {
    userRepo.findByLdapUsername.mockResolvedValueOnce({
      id: 'user-1',
      email: 'old.mail@hbcg.vn',
      name: 'Old Name',
      role: UserRole.MEMBER,
      workspaceId,
      settings: {
        identity: {
          provider: 'ldap',
          ldap: { username: 'nguyen.van.a' },
        },
      },
    });

    await service.provisionDirectoryUser({
      username: 'nguyen.van.a',
      workspaceId,
      role: UserRole.MEMBER,
    });

    expect(userRepo.findByLdapUsername).toHaveBeenCalledWith(
      'nguyen.van.a',
      workspaceId,
    );
    expect(userRepo.findByEmail).not.toHaveBeenCalled();
    expect(userRepo.insertUser).not.toHaveBeenCalled();
    expect(userRepo.updateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Nguyen Van A',
        role: UserRole.MEMBER,
      }),
      'user-1',
      workspaceId,
    );
  });
});
