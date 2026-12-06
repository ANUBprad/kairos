import type { Metadata } from "next";

export const metadata = {
  title: "Terms of Service — Kairos",
  description:
    "Kairos is a workspace-based document and knowledge-processing platform.",
};

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8">
        <h1 className="kairos-editorial-title mt-6 text-4xl sm:text-5xl lg:text-72xl font-normal leading-tight tracking-tight">
          Terms of Service
        </h1>

        <p className="mt-6 text-lg text-muted-foreground">
          Please read these terms carefully before using Kairos.
        </p>

        {/* 1. Acceptance of Terms */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">1. Acceptance of Terms</h2>
          <p>
            Your use of Kairos constitutes your acceptance of these terms.
            If you do not agree to any part of these terms, you may not access
            or use the service.
          </p>
        </div>

        {/* 2. Description of the Service */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">2. Description of the Service</h2>
          <p>
            Kairos is a workspace-based document and knowledge-processing
            platform. Users create workspaces to upload, organize, and reason
            over their own documents and imported sources. The application
            provides AI-powered answers, summaries, and artifacts grounded
            in the user's material.
          </p>
        </div>

        {/* 3. Acceptable Use */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">3. Acceptable Use</h2>
          <p>
            You agree to use Kairos only for lawful, reasonable purposes. You
            must not use the service to:
          </p>
          <ul className="list-disc list-inside space-y-1 text-sm text-muted-foreground">
            <li>Transmit content that violates any law or regulation.</li>
            <li>Infringe the intellectual property rights of any third party.</li>
            <li>Harass or threaten other users.</li>
            <li>Reverse-engineer, decompile, or disassemble any part of the service.</li>
            <li>Use the service for automated extraction or bulk data harvesting
              beyond reasonable personal use.</li>
          </ul>
        </div>

        {/* 4. User Content and Ownership */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">4. User Content and Ownership</h2>
          <p>
            You retain all rights to content you provide to Kairos, including
            documents, notes, and other material. By using the service, you
            grant Kairos the permissions necessary to operate the platform:
            storing your material, processing it for cited answers and
            artifacts, and making it available within your workspaces. We do
            not claim ownership of your content.
          </p>
        </div>

        {/* 5. AI-Generated Outputs */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">5. AI-Generated Outputs</h2>
          <p>
            AI-generated answers, summaries, and artifacts may contain errors or
            omissions. Users should independently verify important information
            against the original sources. Kairos does not guarantee the
            accuracy, completeness, or fitness for any particular purpose of
            AI-generated output.
          </p>
        </div>

        {/* 6. Third-Party Providers */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">6. Third-Party Providers</h2>
          <p>
            Kairos relies on external AI, storage, search, and integration
            providers. Their services have separate terms and privacy policies.
            Make clear that their services may have separate terms and privacy
            policies. We make clear that their services may have separate terms
            and privacy policies.
          </p>
        </div>

        {/* 7. API Keys and Credentials */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">7. API Keys and Credentials</h2>
          <p>
            Users supply their own API credentials for configured providers.
            Users are responsible for protecting their credentials and ensuring
            secure transmission. Kairos does not store raw API keys in a
            retrievable form; specific implementation details are
            deployment-dependent.
          </p>
        </div>

        {/* 8. Availability and Service Changes */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">8. Availability and Service Changes</h2>
          <p>
            Functionality may be interrupted, modified, or become unavailable
            without notice. Kairos does not make an unconditional uptime
            guarantee. Service changes may affect features, models, or
            integrations configured for your deployment.
          </p>
        </div>

        {/* 9. Security and User Responsibilities */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">9. Security and User Responsibilities</h2>
          <p>
            Users should take reasonable precautions to protect their documents
            and credentials. Kairos implements safeguards appropriate to the
            deployment, but no system is immune to breaches or data loss.
            Users are responsible for maintaining backups of their material
            and managing access to their workspaces.
          </p>
        </div>

        {/* 10. Intellectual Property */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">10. Intellectual Property</h2>
          <p>
            Kairos and its branding, logos, and trademarks are the property of
            the operator. Users retain ownership of their content. Nothing in
            these terms transfers ownership of user material to Kairos or the
            operator. Third-party trademarks mentioned in the service are the
            property of their respective owners.
          </p>
        </div>

        {/* 11. Disclaimers */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">11. Disclaimers</h2>
          <p>
            AI-generated outputs may be incomplete, incorrect, or misleading.
            Kairos does not warrant that the service will meet your
            requirements, be uninterrupted, or error-free. Results do not
            constitute professional advice of any kind.
          </p>
        </div>

        {/* 12. Limitation of Liability */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">12. Limitation of Liability</h2>
          <p>
            Kairos and the operator are not liable for any indirect, incidental,
            special, consequential, or punitive damages, including loss of
            profits, data, or business opportunities, arising out of or in
            connection with your use of the service. Some jurisdictions do not
            allow the exclusion of such liability; accordingly, this limitation
            may not apply to you in full.
          </p>
        </div>

        {/* 13. Changes to Terms */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">13. Changes to Terms</h2>
          <p>
            We may update these terms from time to time. We will reflect material
            changes by updating this page. Your continued use of Kairos after
            any such change constitutes acceptance of the new terms.
          </p>
        </div>

        {/* 14. Contact */}
        <div className="mt-10 space-y-3">
          <h2 className="kairos-editorial-title text-2xl font-semibold">14. Contact</h2>
          <p>
            Contact the operator for deployment-specific questions. Do not send
            personal data to this address unless explicitly directed.
          </p>
        </div>
      </div>
    </div>
  );
}