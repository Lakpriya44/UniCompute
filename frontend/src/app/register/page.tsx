import type { Metadata } from "next";
import AuthPage from "@/components/AuthPage";
import { connection } from "next/server";
import { Suspense } from "react";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "Create an account" };

async function Registration() {
  await connection();
  return <AuthPage mode="register" registrationEnabled={process.env.AUTH_REGISTRATION_ENABLED === "true"} />;
}

export default function RegisterPage() {
  return <Suspense fallback={<Loading />}><Registration /></Suspense>;
}
