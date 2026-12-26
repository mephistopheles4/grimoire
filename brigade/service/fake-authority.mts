// A certificate authority for the tests of the owner's own name (phone-name.test.mts), made with the pinned @peculiar/x509:
// its root, an intermediate and the certificates it gives. No real authority is asked, and nothing here is trusted by one.

import { createPrivateKey, webcrypto } from 'node:crypto';
import { x509From } from './x509.ts';

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
const DAY = 24 * 3600 * 1000;

/** How a certificate is given: for how many days, how many of them are over, and whether its file holds the intermediate too. */
export type Issuing = { days?: number; over?: number; hasChain?: boolean };
export type Issued = { cert: string; key: string; endsAt: number };

export async function fakeAuthority(depsDir: string) {
  const x509 = await x509From(depsDir);
  const keysOf = async () => (await webcrypto.subtle.generateKey(ECDSA, true, ['sign', 'verify'])) as CryptoKeyPair;
  const authority = [new x509.BasicConstraintsExtension(true, undefined, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign, true)];
  const [rootKeys, middleKeys] = [await keysOf(), await keysOf()];
  const years = { notBefore: new Date(Date.now() - 400 * DAY), notAfter: new Date(Date.now() + 400 * DAY), signingAlgorithm: ECDSA };
  const root = await x509.X509CertificateGenerator.createSelfSigned({ name: 'CN=grimoire test root', ...years, keys: rootKeys, extensions: authority });
  const middle = await x509.X509CertificateGenerator.create({ subject: 'CN=grimoire test intermediate', issuer: root.subject, ...years, publicKey: middleKeys.publicKey, signingKey: rootKeys.privateKey, extensions: authority });
  return {
    root: root.toString('pem'),
    async issue(name: string, { days = 90, over = 1, hasChain = true }: Issuing = {}): Promise<Issued> {
      const keys = await keysOf();
      const from = Math.floor((Date.now() - over * DAY) / 1000) * 1000;
      const endsAt = from + days * DAY;
      const leaf = await x509.X509CertificateGenerator.create({
        subject: `CN=${name}`,
        issuer: middle.subject,
        notBefore: new Date(from),
        notAfter: new Date(endsAt),
        signingAlgorithm: ECDSA,
        publicKey: keys.publicKey,
        signingKey: middleKeys.privateKey,
        extensions: [new x509.SubjectAlternativeNameExtension([{ type: 'dns', value: name }]), new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]), new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true)],
      });
      const key = createPrivateKey({ key: Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)), format: 'der', type: 'pkcs8' }).export({ type: 'pkcs8', format: 'pem' }) as string;
      return { cert: [leaf, ...(hasChain ? [middle] : [])].map(one => one.toString('pem')).join('\n'), key, endsAt };
    },
  };
}
