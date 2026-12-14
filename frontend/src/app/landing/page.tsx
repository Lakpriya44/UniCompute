
import type { Metadata } from "next";
import Link from "next/link";

import {
  ArrowRight,
  Cpu,
  CircuitBoard,
  Layers3,
  Activity,
  Send,
  ArrowUpRight,
  Zap,
} from "lucide-react";

import styles from "@/styles/landing.module.css";
import BlurText from "@/components/fx/BlurText";
import ShinyText from "@/components/fx/ShinyText";
import SpotlightCard from "@/components/fx/SpotlightCard";
import ClusterPreview from "@/components/landing/ClusterPreview";
import Reveal from "@/components/fx/Reveal";
import HeroCircuit from "@/components/fx/HeroCircuit";
import FaqAccordion from "@/components/fx/FaqAccordion";

export const metadata: Metadata = {
  title: "UniCompute | Research computing, simplified",
  description:
    "Access university HPC resources, submit jobs, and manage computing workloads with UniCompute.",
};

const features = [
  {
    icon: CircuitBoard,
    title: "Computing Resources",
    text: "Choose the CPU, GPU, and memory resources your research needs.",
    href: "/resources",
    label: "Explore resources",
  },
  {
    icon: Layers3,
    title: "Simple Job Submission",
    text: "Configure and submit HPC workloads without complex commands.",
    href: "/jobs/new",
    label: "Configure a workload",
  },
  {
    icon: Activity,
    title: "Job Monitoring",
    text: "Track job progress, view history, and manage resource usage.",
    href: "/dashboard",
    label: "View dashboard",
  },
];

const faqs = [
  ["What can I run on UniCompute?", "Choose CPU cores, GPUs, memory and wall time for your research workload, then submit it to the queue and follow its status from the dashboard."],
  ["How do credits work?", "Every new account starts with 250 credits. The estimated cost is reserved when you submit, then settled when the job completes, fails or is cancelled."],
  ["Is this connected to a real cluster?", "Not yet. UniCompute currently runs on a Mock Slurm scheduler, so resources, execution and credits are simulated for development and demonstration."],
  ["Do I need to know Slurm commands?", "No. You fill in a simple form and UniCompute prepares the scheduler request for you."],
] as const;

export default function LandingPage() {
  return (
    <div className={styles.landing}>
      <a href="#landing-main" className="skip-link">
        Skip to content
      </a>

      {/* Navigation */}
      <header className={styles.header}>
        <Link className={styles.brand} href="/">
          <span>
            <Cpu size={27} />
          </span>
          UniCompute
          <span className={styles.brandDot}>.</span>
        </Link>

        <nav aria-label="Landing navigation">
          <a href="#capabilities">Capabilities</a>

          <Link href="/docs">
            Documentation
          </Link>

          <Link href="/login" className={styles.navLogin}>
            Sign in <ArrowUpRight size={14} />
          </Link>
          <Link href="/register" className={styles.navRegister}>Register <ArrowRight size={14} /></Link>
        </nav>
      </header>

      <main id="landing-main">
        {/* Hero with circuit-board background */}
        <section
          className={styles.hero}
          aria-labelledby="landing-title"
        >

          <HeroCircuit />
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <div className={styles.kicker}>
                <span />
                UNIVERSITY HIGH-PERFORMANCE COMPUTING
              </div>

              <h1 id="landing-title">
                <BlurText text="More possibilities." className={styles.plainLine} />
                <br />
                <span><BlurText text="Less complexity." delay={0.3} /></span>
              </h1>

              <p className={styles.introCopy}>
                Access computing resources, submit HPC jobs, and track your workloads
                in one university workspace.
              </p>
              <div className={styles.actions}>
                <Link href="/register" className={styles.getStarted}>
                  <ShinyText>Register</ShinyText><ArrowRight size={18} />
                </Link>
                <Link href="/login" className={styles.loginButton}>
                  Sign in<ArrowUpRight size={16} />
                </Link>
              </div>
              <ol className={styles.jobFlow} aria-label="How a compute job runs">
                <li><span><Send aria-hidden="true" /></span>Submit</li>
                <li><span><Layers3 aria-hidden="true" /></span>Queue</li>
                <li><span><Cpu aria-hidden="true" /></span>Compute</li>
              </ol>
            </div>
            <ClusterPreview />
          </div>
        </section>

        {/* Platform Features */}
        <section
          id="capabilities"
          className={styles.capabilities}
        >
          <Reveal>
          <div className={styles.sectionIntro}>
            <p>WHAT YOU CAN DO</p>

            <h2>Everything you need to get computing.</h2>

            <span>
              Access, manage, and monitor HPC resources
              from one platform.
            </span>
          </div>
          </Reveal>

          <div className={styles.features}>
            {features.map(
              ({ icon: Icon, title, text, href, label }, i) => (
                <Reveal key={title} delay={i * 0.12}>
                <SpotlightCard className={styles.featureCard} color="rgba(23, 107, 209, .12)">
                  <div className={styles.featureTop}>
                    <Icon size={23} />
                    </div>

                  <h3>{title}</h3>
                  <p>{text}</p>

                  <Link href={href}>
                    {label}
                    <ArrowRight size={14} />
                  </Link>
                </SpotlightCard>
                </Reveal>
              )
            )}
          </div>
        </section>

        {/* Frequently asked questions (Radix Accordion) */}
        <section className={styles.faq} aria-labelledby="landing-faq-title">
          <Reveal>
            <div className={styles.faqInner}>
              <div>
                <p className={styles.faqKicker}>QUESTIONS</p>
                <h2 id="landing-faq-title">Good to know before you start.</h2>
              </div>
              <FaqAccordion items={[...faqs]} tone="dark" />
            </div>
          </Reveal>
        </section>

        {/* Mock Environment Notice */}
        <section className={styles.demoNote}>
          <Zap size={18} />

          <p>
            <strong>Built for research.</strong>{" "}
            UniCompute currently uses a Mock Slurm
            scheduler. Resources, execution, and
            credits are simulated.
          </p>

          <Link href="/docs">
            Learn more
            <ArrowUpRight size={15} />
          </Link>
        </section>
      </main>

      {/* Footer */}
      <footer className={styles.footer}>
        <Link className={styles.brand} href="/">
          <Cpu size={20} />
          UniCompute
        </Link>

        <span>Research computing, simplified.</span>

        <Link href="/support">
          Support
          <ArrowUpRight size={12} />
        </Link>
      </footer>
    </div>
  );
}
