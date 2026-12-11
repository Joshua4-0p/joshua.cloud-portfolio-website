import {
  CognitoIdentityProviderClient, ListUsersCommand, AdminLinkProviderForUserCommand, AdminListGroupsForUserCommand, type UserType,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PreSignUpTriggerEvent } from 'aws-lambda';

/**
 * Cognito pre-sign-up trigger: one account per email (design §2.3, ruling R7-3).
 * - A first Google sign-in whose email Google marks verified, and that already belongs to a verified user, is linked to
 *   that user (one `sub`). Never into an admin: a takeover there would reach the blog admin. Cognito then fails that
 *   very sign-in once ("Already found an entry for username"); /account/ retries it automatically.
 * - An email sign-up whose email already signs in with Google is refused: linking the other way is impossible
 *   (AdminLinkProviderForUser's source must be an external identity that has not signed in yet).
 * Emails match case-insensitively. Attached to the imported pool out of band (ruling R7-1), never by CloudFormation.
 * Needs the Google IdP attribute mapping email_verified → email_verified (controller deploy step).
 */
export function makePreSignUpHandler({ cognito }: { cognito: CognitoIdentityProviderClient }) {
  /** Users with this email as given or lower-cased (ListUsers' `=` is exact), deduped. */
  async function usersByEmail(UserPoolId: string, email: string): Promise<UserType[]> {
    const byName = new Map<string, UserType>();
    for (const e of new Set([email, email.toLowerCase()])) {
      const { Users = [] } = await cognito.send(new ListUsersCommand({ UserPoolId, Filter: `email = "${e.replace(/["\\]/g, '\\$&')}"` }));
      for (const u of Users) byName.set(u.Username ?? '', u);
    }
    return [...byName.values()];
  }

  return async (event: PreSignUpTriggerEvent): Promise<PreSignUpTriggerEvent> => {
    const external = event.triggerSource === 'PreSignUp_ExternalProvider';
    if (!external && event.triggerSource !== 'PreSignUp_SignUp') return event;
    const { email, email_verified } = event.request.userAttributes;
    if (!email) return event;
    if (external && String(email_verified) !== 'true') return event; // never link on an address Google did not verify
    const users = await usersByEmail(event.userPoolId, email);
    if (!external) {
      if (users.some((u) => u.UserStatus === 'EXTERNAL_PROVIDER')) throw new Error('This email already signs in with Google. Use Continue with Google.');
      return event;
    }
    const verified = (u: UserType) => u.Attributes?.find((a) => a.Name === 'email_verified')?.Value === 'true';
    const target = users.find((u) => u.UserStatus !== 'EXTERNAL_PROVIDER' && verified(u));
    const googleSub = /^google_(.+)$/i.exec(event.userName)?.[1];
    if (!target?.Username || !googleSub) return event;
    const { Groups = [] } = await cognito.send(new AdminListGroupsForUserCommand({ UserPoolId: event.userPoolId, Username: target.Username }));
    if (Groups.some((g) => g.GroupName === 'admin')) return event;
    await cognito.send(new AdminLinkProviderForUserCommand({
      UserPoolId: event.userPoolId,
      DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: target.Username },
      SourceUser: { ProviderName: 'Google', ProviderAttributeName: 'Cognito_Subject', ProviderAttributeValue: googleSub },
    }));
    return event;
  };
}

export const handler = makePreSignUpHandler({ cognito: new CognitoIdentityProviderClient({}) });
