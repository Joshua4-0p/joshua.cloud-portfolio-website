import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { CognitoIdentityProviderClient, ListUsersCommand, AdminLinkProviderForUserCommand, type UserStatusType } from '@aws-sdk/client-cognito-identity-provider';
import { makePreSignUpHandler } from './presignup';

const cognito = new CognitoIdentityProviderClient({});
const cip = mockClient(cognito);
const handler = makePreSignUpHandler({ cognito });

const event = (triggerSource: string, userName: string, email = 'ada@example.com'): any => ({
  triggerSource, userPoolId: 'us-east-1_P', userName, request: { userAttributes: { email } }, response: {},
});
const user = (Username: string, UserStatus: UserStatusType, verified = 'true') => ({
  Username, UserStatus, Attributes: [{ Name: 'email', Value: 'ada@example.com' }, { Name: 'email_verified', Value: verified }],
});

beforeEach(() => { cip.reset(); cip.on(AdminLinkProviderForUserCommand).resolves({}); });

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
