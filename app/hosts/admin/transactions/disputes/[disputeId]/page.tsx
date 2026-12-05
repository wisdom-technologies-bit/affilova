import Link from "next/link"
import { notFound } from "next/navigation"

import { ErrorNotice } from "@/components/affiliate/status-pill"
import { DisputeDetailView } from "@/components/admin-finance/disputes"
import { PageHeader } from "@/components/app-shell/page-header"
import { getDisputeDetailAction, getDisputeFactsAction } from "@/lib/admin/dispute-actions"
import { can } from "@/lib/identity/permissions"
import { getAuthUser, getUserRoles } from "@/lib/identity/session"

export const dynamic = "force-dynamic"

// One dispute: the facts, the timeline, the evidence and the decision.
//
// The role check happens here, in the actions, and inside every database
// function. A support member who types the address by hand gets the same line as
// a stranger.

export default async function AdminDisputePage({
  params,
}: {
  params: Promise<{ disputeId: string }>
}) {
  const { disputeId } = await params
  const user = await getAuthUser()

  if (user === null) {
    return (
      <>
        <PageHeader title="Dispute" />
        <ErrorNotice message="Sign in to continue." />
      </>
    )
  }

  const roles = await getUserRoles(user.id)

  if (!can(roles, "disputes:manage")) {
    return (
      <>
        <PageHeader title="Dispute" />
        <ErrorNotice message="You do not have access to that." />
      </>
    )
  }

  const [detail, facts] = await Promise.all([
    getDisputeDetailAction({ disputeId }),
    getDisputeFactsAction({ disputeId }),
  ])

  if (!detail.ok) {
    if (detail.error === "That record does not exist.") {
      notFound()
    }

    return (
      <>
        <PageHeader title="Dispute" />
        <ErrorNotice message={detail.error} />
      </>
    )
  }

  if (!facts.ok) {
    return (
      <>
        <PageHeader title="Dispute" />
        <ErrorNotice message={facts.error} />
      </>
    )
  }

  return (
    <>
      <PageHeader title={`Dispute on ${detail.data.orderNumber}`} />

      <p className="mb-4 text-dense text-text-muted">
        Evidence, deadlines and the decision. Nothing here moves money except the decision itself.
      </p>

      <p className="mb-4 text-dense">
        <Link href="/transactions?tab=disputes" className="underline underline-offset-2">
          Back to the disputes queue
        </Link>
      </p>

      <DisputeDetailView
        detail={detail.data}
        facts={facts.data}
        canDecide={can(roles, "disputes:manage")}
        now={new Date().toISOString()}
        viewerId={user.id}
      />
    </>
  )
}
