import type { Metadata } from "next";

export const metadata = {
  title: "Privacy — Kairos",
  description:
    "Kairos turns your documents and knowledge into cited answers, study material, and a podcast you can interrupt.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8">
        <h1 className="kairos-editorial-title mt-6 text-4xl sm:text-5xl lg:text-72xl font-normal leading-tight tracking-tight">
          Privacy Policy
        </h1>

        <p className="mt-6 text-lg text-muted-foreground">
          Kairos is a workspace-based document and knowledge-processing platform.
          This policy explains how we handle the information you provide and
          generate while using the service.
        </p>

        {/* 1. Introduction */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">1. Introduction</h2>
          <p>
            Kairos is a platform for organizing, querying, and generating from
            your own documents and knowledge sources. You upload or import material
            into workspaces, and the application processes that material to
            enable cited answers, summaries, and other artifacts.
          </p>
        </div>

        {/* 2. Information We Process */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            2. Information We Process
          </h2>
          <p>
            We process the following categories of information:
          </p>
          <ul className="list-disc list-inside space-y-2 text-sm text-muted-foreground">
            <li>
              Documents and files you upload to a workspace.
            </li>
            <li>
              Information imported through connected services (e.g. Google Drive,
              GitHub).
            </li>
            <li>
              Workspace names, descriptions, and organisation data.
            </li>
            <li>
              Conversations and prompts you submit within a workspace.
            </li>
            <li>
              Generated summaries, artifacts, and other outputs.
            </li>
            <li>
              Provider configuration and API credentials you supply for AI
              generation and integrations.
            </li>
            <li>
              Technical and operational information necessary to run the
              application (e.g. IP address, browser type, timestamp).
            </li>
          </ul>
          <p className="mt-4 text-xs text-stone-500 dark:text-stone-400">
            We distinguish between information you provide, information generated
            by your usage, and information processed by external integrations.
          </p>
        </div>

        {/* 3. How Information Is Used */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            3. How Information Is Used
          </h2>
          <p>
            We use information to operate workspaces, process uploaded and imported
            materials, answer questions, generate summaries and artifacts, maintain
            source references, and support reliability and security. We also use
            information to diagnose errors and improve the service.
          </p>
        </div>

        {/* 4. AI Providers and External Services */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            4. AI Providers and External Services
          </h2>
          <p>
            Data submitted for AI processing may be transmitted to the AI provider
            configured for this application. Google Drive and GitHub integrations
            may exchange data with their respective providers when users connect
            and use them. This deployment does not claim that providers never
            retain or train on submitted data; users should review the individual
            provider's terms and configuration.
          </p>
        </div>

        {/* 5. API Keys and Credentials */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            5. API Keys and Credentials
          </h2>
          <p>
            Users configure their own provider credentials through the application
            interface. API keys should be protected, transmitted securely, and
            stored using appropriate server-side encryption. This deployment
            implements encryption for stored credentials; specific implementation
            details are deployment-dependent.
          </p>
        </div>

        {/* 6. Data Storage and Retention */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            6. Data Storage and Retention
          </h2>
          <p>
            Information is stored in the database configured for this deployment.
            Retention practices vary by deployment and are not universally
            guaranteed. Please contact the operator for deployment-specific
            retention information.
          </p>
        </div>

        {/* 7. Data Sharing */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            7. Data Sharing
          </h2>
          <p>
            Information may be processed by configured AI providers and infrastructure
            services as described in this policy. We do not claim that no third
            party ever receives data if external providers are involved; the scope
            of sharing is determined by the features you enable and the configured
            integrations.
          </p>
        </div>

        {/* 8. Security */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            8. Security
          </h2>
          <p>
            We implement reasonable technical and organisational safeguards for the
            data we process. No system is immune to breaches; we identify deployment-
            specific safeguards when relevant.
          </p>
        </div>

        {/* 9. User Choices and Data Control */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            9. User Choices and Data Control
          </h2>
          <p>
            You can manage workspaces, imported material, credentials, and stored
            data through the application interface. Specific capabilities depend
            on the deployment and configured features. This deployment does not
            promise universal deletion functionality; operator-specific options
            are available upon request.
          </p>
        </div>

        {/* 10. Children's Privacy */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            10. Children's Privacy
          </h2>
          <p>
            Kairos is not directed to children under 13. We knowingly collect no
            personal information from children in that age range. If you are a
            parent or guardian and believe your child has provided us with personal
            information, please contact the operator.
          </p>
        </div>

        {/* 11. Policy Updates */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            11. Policy Updates
          </h2>
          <p>
            We may update this privacy policy from time to time. We will reflect
            material changes by updating this page. Your continued use of Kairos
            after any such change constitutes acceptance of the new terms.
          </p>
        </div>

        {/* 12. Contact */}
        <div className="mt-10 space-y-4">
          <h2 className="kairos-editorial-title text-2xl font-semibold">
            12. Contact
          </h2>
          <p>
            Contact the operator for deployment-specific questions. Do not send
            personal data to this address unless explicitly directed.
          </p>
        </div>
      </div>
    </div>
  );
}