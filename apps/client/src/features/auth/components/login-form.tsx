import { z } from "zod/v4";
import { useForm } from "@mantine/form";
import { zod4Resolver } from "mantine-form-zod-resolver";
import useAuth from "@/features/auth/hooks/use-auth";
import {
  Container,
  Title,
  TextInput,
  Button,
  PasswordInput,
  Box,
  Anchor,
  Group,
  SegmentedControl,
  Divider,
} from "@mantine/core";
import classes from "./auth.module.css";
import { useRedirectIfAuthenticated } from "@/features/auth/hooks/use-redirect-if-authenticated.ts";
import { Link, useNavigate } from "react-router-dom";
import APP_ROUTE, { getPostLoginRedirect } from "@/lib/app-route.ts";
import { useTranslation } from "react-i18next";
import SsoLogin from "@/ee/components/sso-login.tsx";
import { useWorkspacePublicDataQuery } from "@/features/workspace/queries/workspace-query.ts";
import { Error404 } from "@/components/ui/error-404.tsx";
import React, { useEffect, useState } from "react";
import { AuthLayout } from "./auth-layout.tsx";
import { ldapLogin, getLdapStatus } from "@/features/auth/services/auth-service.ts";
import { notifications } from "@mantine/notifications";

const emailFormSchema = z.object({
  email: z
    .email()
    .min(1, { message: "email is required" }),
  password: z.string().min(1, { message: "Password is required" }),
});
type EmailFormValues = z.infer<typeof emailFormSchema>;

const ldapFormSchema = z.object({
  username: z.string().min(1, { message: "Username is required" }),
  password: z.string().min(1, { message: "Password is required" }),
});
type LdapFormValues = z.infer<typeof ldapFormSchema>;

export function LoginForm() {
  const { t } = useTranslation();
  const { signIn, isLoading } = useAuth();
  const navigate = useNavigate();
  useRedirectIfAuthenticated();
  const {
    data,
    isLoading: isDataLoading,
    isError,
    error,
  } = useWorkspacePublicDataQuery();

  const [loginMode, setLoginMode] = useState<string>("ldap");
  const [ldapEnabled, setLdapEnabled] = useState(false);
  const [ldapLoading, setLdapLoading] = useState(false);

  useEffect(() => {
    getLdapStatus()
      .then((res) => {
        setLdapEnabled(res.enabled);
        if (!res.enabled) setLoginMode("email");
      })
      .catch(() => {
        setLdapEnabled(false);
        setLoginMode("email");
      });
  }, []);

  const emailForm = useForm<EmailFormValues>({
    validate: zod4Resolver(emailFormSchema),
    initialValues: { email: "", password: "" },
  });

  const ldapForm = useForm<LdapFormValues>({
    validate: zod4Resolver(ldapFormSchema),
    initialValues: { username: "", password: "" },
  });

  async function onEmailSubmit(data: EmailFormValues) {
    await signIn(data);
  }

  async function onLdapSubmit(values: LdapFormValues) {
    setLdapLoading(true);
    try {
      await ldapLogin(values);
      setLdapLoading(false);
      navigate(getPostLoginRedirect());
    } catch (err: any) {
      setLdapLoading(false);
      notifications.show({
        message: err.response?.data?.message || "LDAP authentication failed",
        color: "red",
      });
    }
  }

  if (isDataLoading) {
   return null;
  }

  if (isError && error?.["response"]?.status === 404) {
    return <Error404 />;
  }

  return (
    <AuthLayout>
      <Container size={420} className={classes.container}>
        <Box p="xl" className={classes.containerBox}>
          <Title order={1} size="h2" ta="center" fw={500} mb="md">
            {t("Login")}
          </Title>

          <SsoLogin />

          {!data?.enforceSso && (
            <>
              {ldapEnabled && (
                <SegmentedControl
                  fullWidth
                  mb="md"
                  value={loginMode}
                  onChange={(value) => setLoginMode(value)}
                  data={[
                    { label: "LDAP", value: "ldap" },
                    { label: "Email", value: "email" },
                  ]}
                />
              )}

              {loginMode === "ldap" && ldapEnabled ? (
                <form onSubmit={ldapForm.onSubmit(onLdapSubmit)}>
                  <TextInput
                    id="ldap-username"
                    label={t("Username")}
                    placeholder="your.username"
                    variant="filled"
                    data-autofocus
                    {...ldapForm.getInputProps("username")}
                  />

                  <PasswordInput
                    label={t("Password")}
                    placeholder={t("Your LDAP password")}
                    variant="filled"
                    mt="md"
                    {...ldapForm.getInputProps("password")}
                  />

                  <Button
                    type="submit"
                    fullWidth
                    mt="md"
                    loading={ldapLoading}
                  >
                    {t("Sign in with LDAP")}
                  </Button>
                </form>
              ) : (
                <form onSubmit={emailForm.onSubmit(onEmailSubmit)}>
                  <TextInput
                    id="email"
                    type="email"
                    label={t("Email")}
                    placeholder="email@example.com"
                    variant="filled"
                    {...emailForm.getInputProps("email")}
                  />

                  <PasswordInput
                    label={t("Password")}
                    placeholder={t("Your password")}
                    variant="filled"
                    mt="md"
                    {...emailForm.getInputProps("password")}
                  />

                  <Group justify="flex-end" mt="sm">
                    <Anchor
                      to={APP_ROUTE.AUTH.FORGOT_PASSWORD}
                      component={Link}
                      underline="never"
                      size="sm"
                    >
                      {t("Forgot your password?")}
                    </Anchor>
                  </Group>

                  <Button type="submit" fullWidth mt="md" loading={isLoading}>
                    {t("Sign In")}
                  </Button>
                </form>
              )}
            </>
          )}
        </Box>
      </Container>
    </AuthLayout>
  );
}
