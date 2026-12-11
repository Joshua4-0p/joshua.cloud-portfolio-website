import { CognitoIdentityProviderClient, ListUsersCommand, AdminLinkProviderForUserCommand } from '@aws-sdk/client-cognito-identity-provider';
import type { PreSignUpTriggerEvent } from 'aws-lambda';

/**
 * Cognito pre-sign-up trigger: one account per email (design §2.3, ruling R7-3).
 * - A first Google sign-in whose email already belongs to a verified user is linked to that user (one `sub`). Cognito
 *   then fails that very sign-in once ("Already found an entry for username"); /account/ retries it automatically.
 * - An email sign-up whose email already signs in with Google is refused: linking the other way is impossible
 *   (AdminLinkProviderForUser's source must be an external identity that has not signed in yet).
 * Attached to the imported pool out of band (ruling R7-1), never by CloudFormation.
 */
export function makePreSignUpHandler({ cognito }: { cognito: CognitoIdentityProviderClient }) {
  return async (event: PreSignUpTriggerEvent): Promise<PreSignUpTriggerEvent> => {
    const external = event.triggerSource === 'PreSignUp_ExternalProvider';
    if (!external && event.triggerSource !== 'PreSignUp_SignUp') return event;
    const email = event.request.userAttributes.email;
    if (!email) return event;
    const { Users = [] } = await cognito.send(new ListUsersCommand({
      UserPoolId: event.userPoolId, Filter: `email = "${email.replace(/["\\]/g, '\\$&')}"`,
    }));
    const attr = (u: (typeof Users)[number], n: string) => u.Attributes?.find((a) => a.Name === n)?.Value;
    if (!external) {
      if (Users.some((u) => u.UserStatus === 'EXTERNAL_PROVIDER')) throw new Error('This email already signs in with Google. Use Continue with Google.');
      return event;
    }
    const target = Users.find((u) => u.UserStatus !== 'EXTERNAL_PROVIDER' && attr(u, 'email_verified') === 'true');
    const googleSub = /^google_(.+)$/i.exec(event.userName)?.[1];
    if (target?.Username && googleSub) {
      await cognito.send(new AdminLinkProviderForUserCommand({
        UserPoolId: event.userPoolId,
        DestinationUser: { ProviderName: 'Cognito', ProviderAttributeValue: target.Username },
        SourceUser: { ProviderName: 'Google', ProviderAttributeName: 'Cognito_Subject', ProviderAttributeValue: googleSub },
      }));
    }
    return event;
  };
}

export const handler = makePreSignUpHandler({ cognito: new CognitoIdentityProviderClient({}) });
