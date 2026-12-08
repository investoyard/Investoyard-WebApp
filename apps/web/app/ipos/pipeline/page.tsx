import { istToday } from '@investoyard/shared-types';
import { getPipeline } from '@/lib/api';
import { PipelineHub } from '@/components/PipelineHub';

export const metadata = {
  title: 'IPO Pipeline — DRHP Filed & SEBI Approved IPOs | Investoyard',
  description: 'Every Mainboard company that has filed its DRHP with SEBI, and where it stands: under SEBI review, SEBI approved, or RHP filed — with the DRHP and RHP documents from SEBI.',
};

export default async function PipelinePage() {
  return <PipelineHub baked={await getPipeline()} builtOn={istToday()} />;
}
