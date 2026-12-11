import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { CognitoIdentityProviderClient, ListUsersCommand, AdminLinkProviderForUserCommand, AdminListGroupsForUserCommand, type UserStatusType } from '@aws-sdk/client-cognito-identity-provider';
import { makePreSignUpHandler } from './presignup';

const cognito = new CognitoIdentityProviderClient({});
const cip = mockClient(cognito);
const handler = makePreSignUpHandler({ cognito });

const event = (triggerSource: string, userName: string, email = 'ada@example.com', email_verified: string | boolean = 'true'): any => ({
  triggerSource, userPoolId: 'us-east-1_P', userName, request: { userAttributes: { email, email_verified } }, response: {},
});
const user = (Username: string, UserStatus: UserStatusType, verified = 'true') => ({
  Username, UserStatus, Attributes: [{ Name: 'email', Value: 'ada@example.com' }, { Name: 'email_verified', Value: verified }],
});

beforeEach(() => {
  cip.reset();
  cip.on(AdminLinkProviderForUserCommand).resolves({});
  cip.on(AdminListGroupsForUserCommand).resolves({ Groups: [] });
});

describe('presignup', () => {
  it('presignup links Google to an existing email user', async () => {
    cip.on(ListUsersCommand).resolves({ Users: [user('ada', 'CONFIRMED')] });
    const e = event('PreSignUp_ExternalProvider', 'Google_1234567890');
    expect(await handler(e)).toBe(e);
    expect(cip.commandCalls(ListUsersCommand)[0].args[0].input).toMatchObject({ UserPoolId: 'us-east-1_P', Filter: 'email = "ada@example.com"' });
    expect(cip.commandCalls(AdminLinkProviderForUserCommand)[0].args[0].input).toEqual({
      UserPoolId: 'us-east-1_P',
      DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: 'ada' },
      SourceUser: { ProviderName: 'Google', ProviderAttributeName: 'Cognito_Subject', ProviderAttributeValue: '1234567890' },
    });
  });

  it('does not link when the Google side does not say its email is verified', async () => {
    cip.on(ListUsersCommand).resolves({ Users: [user('ada', 'CONFIRMED')] });
    const missing = event('PreSignUp_ExternalProvider', 'Google_1');
    delete missing.request.userAttributes.email_verified; // the mapping not configured yet
    for (const e of [event('PreSignUp_ExternalProvider', 'Google_1', 'ada@example.com', 'false'), event('PreSignUp_ExternalProvider', 'Google_1', 'ada@example.com', ''), missing]) {
      expect(await handler(e)).toBe(e);
    }
    expect(cip.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0);
    await handler(event('PreSignUp_ExternalProvider', 'Google_1', 'ada@example.com', true)); // a boolean true is fine
    expect(cip.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(1);
  });

  it('never links into a user in the admin group', async () => {
    cip.on(ListUsersCommand).resolves({ Users: [user('owner', 'CONFIRMED')] });
    cip.on(AdminListGroupsForUserCommand).resolves({ Groups: [{ GroupName: 'admin' }] });
    const e = event('PreSignUp_ExternalProvider', 'Google_1');
    expect(await handler(e)).toBe(e);
    expect(cip.commandCalls(AdminListGroupsForUserCommand)[0].args[0].input).toMatchObject({ UserPoolId: 'us-east-1_P', Username: 'owner' });
    expect(cip.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0);
  });

  it('matches the email case-insensitively (as given and lower-cased, deduped)', async () => {
    cip.on(ListUsersCommand).callsFake((i) => ({ Users: i.Filter === 'email = "ada@example.com"' ? [user('ada', 'CONFIRMED')] : [] }));
    await handler(event('PreSignUp_ExternalProvider', 'Google_7', 'Ada@Example.com'));
    expect(cip.commandCalls(ListUsersCommand).map((c) => c.args[0].input.Filter)).toEqual(['email = "Ada@Example.com"', 'email = "ada@example.com"']);
    expect(cip.commandCalls(AdminLinkProviderForUserCommand)[0].args[0].input.DestinationUser!.ProviderAttributeValue).toBe('ada');
    cip.on(ListUsersCommand).resolves({ Users: [user('Google_1', 'EXTERNAL_PROVIDER')] }); // both queries find the same user
    await expect(handler(event('PreSignUp_SignUp', 'x', 'ADA@example.com'))).rejects.toThrow(/already signs in with Google/);
  });

  it('accepts a lower-case google_ prefix', async () => {
    cip.on(ListUsersCommand).resolves({ Users: [user('ada', 'CONFIRMED')] });
    await handler(event('PreSignUp_ExternalProvider', 'google_42'));
    expect(cip.commandCalls(AdminLinkProviderForUserCommand)[0].args[0].input.SourceUser!.ProviderAttributeValue).toBe('42');
  });

  it('does not link to an unverified email or when nobody has it', async () => {
    cip.on(ListUsersCommand).resolves({ Users: [user('ada', 'CONFIRMED', 'false')] });
    await handler(event('PreSignUp_ExternalProvider', 'Google_1'));
    cip.on(ListUsersCommand).resolves({ Users: [] });
    await handler(event('PreSignUp_ExternalProvider', 'Google_1'));
    expect(cip.commandCalls(AdminLinkProviderForUserCommand)).toHaveLength(0);
  });

  it('an email sign-up whose email already signs in with Google is refused (R7-3)', async () => {
    cip.on(ListUsersCommand).resolves({ Users: [user('Google_1', 'EXTERNAL_PROVIDER')] });
    await expect(handler(event('PreSignUp_SignUp', 'new-user'))).rejects.toThrow('This email already signs in with Google. Use Continue with Google.');
    cip.on(ListUsersCommand).resolves({ Users: [] });
    const e = event('PreSignUp_SignUp', 'new-user');
    expect(await handler(e)).toBe(e);
  });

  it('other trigger sources pass through untouched; quotes in the email are escaped in the filter', async () => {
    const e = event('PreSignUp_AdminCreateUser', 'x');
    expect(await handler(e)).toBe(e);
    expect(cip.commandCalls(ListUsersCommand)).toHaveLength(0);
    cip.on(ListUsersCommand).resolves({ Users: [] });
    await handler(event('PreSignUp_SignUp', 'x', 'a"b\\c@example.com'));
    expect(cip.commandCalls(ListUsersCommand)[0].args[0].input.Filter).toBe('email = "a\\"b\\\\c@example.com"');
  });
});
