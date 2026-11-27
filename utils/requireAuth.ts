import type { GetServerSideProps } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "@/pages/api/auth/[...nextauth]";

const serialize = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export const requireAuth: GetServerSideProps = async ({ req, res }) => {
  const session = await getServerSession(req, res, authOptions);
  if (!session) {
    return { redirect: { destination: "/", permanent: false } };
  }
  return { props: { session: serialize(session) } };
};

export const requireAdmin: GetServerSideProps = async ({ req, res }) => {
  const session: any = await getServerSession(req, res, authOptions);
  if (!session?.user?.admin) {
    return { notFound: true };
  }
  return { props: { session: serialize(session) } };
};

export const optionalAuth: GetServerSideProps = async ({ req, res }) => {
  const session = await getServerSession(req, res, authOptions);
  return { props: { session: session ? serialize(session) : null } };
};