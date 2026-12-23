import { useRouter } from 'next/router';
import Head from 'next/head';
import { FocusLayout } from '../../components/FocusLayout';
import { NextPageWithLayout } from '../_app';
import { FocusExpressionEditor } from '../../components/FocusExpressionEditor';
import { PublishPanel } from '../../components/PublishPanel';
import { ModeOption, normalizeSampleRate } from '../../model/expression';
import { usePostEditor } from '../../hooks/usePostEditor';
import { useEffect } from 'react';

const page: NextPageWithLayout = function FocusCreatePage() {
  const router = useRouter();
  const editor = usePostEditor({
    mode: 'create',
    initialMode: ModeOption.Uint8,
    loopPreview: true,
  });

  // On first load, prefill from URL query parameter
  useEffect(() => {
    if (!router.isReady || !editor.isStateLoaded) return;
    if (typeof window === 'undefined') return;

    const { q } = router.query;
    const qStr = typeof q === 'string' ? q : undefined;

    if (qStr) {
      try {
        const decoded = atob(qStr);
        const parsed = JSON.parse(decoded) as {
          title?: string;
          expr?: string;
          mode?: ModeOption;
          sr?: number;
        } | null;

        if (parsed && typeof parsed.expr === 'string') {
          editor.setState({
            title: parsed.title,
            expression: parsed.expr,
            mode: parsed.mode,
            sampleRate: parsed.sr ? normalizeSampleRate(parsed.sr) : undefined,
          });
        }
      } catch {
        // ignore malformed q param
      }
    }
    // Only run once when state is loaded and router is ready
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, editor.isStateLoaded]);

  return (
    <>
      <Head>
        <title>Create - BytebeatCloud</title>
        <meta name="description" content="Create a new bytebeat on BytebeatCloud" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="Create - BytebeatCloud" />
        <meta property="og:description" content="Create a new bytebeat on BytebeatCloud" />
        <meta
          property="og:image"
          content={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/og/create${editor.expression ? `?expr=${encodeURIComponent(editor.expression)}` : ''}`}
        />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      {!editor.isStateLoaded && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            color: 'white',
          }}
        >
          Loading...
        </div>
      )}
      <FocusLayout
        expression={editor.expression}
        mode={editor.mode}
        onModeChange={editor.setMode}
        sampleRate={editor.sampleRate}
        onSampleRateChange={editor.setSampleRate}
        isPlaying={editor.isPlaying}
        onPlayClick={editor.onPlayClick}
        liveUpdateEnabled={editor.liveUpdateEnabled}
        onLiveUpdateChange={editor.setLiveUpdateEnabled}
        onPublish={() => editor.setIsPublishPanelOpen(true)}
        isLoggedIn={!!editor.user}
        username={editor.username}
        title={editor.title}
        onTitleChange={editor.setTitle}
        onExitFocusMode={() => void router.push('/create')}
        runtimeError={editor.validationIssue?.message ?? editor.lastError}
      >
        <section style={{ width: '100%', height: '100%', overflow: 'auto' }}>
          <FocusExpressionEditor
            value={editor.expression}
            mode={editor.mode}
            onChange={editor.handleExpressionChange}
          />
        </section>
      </FocusLayout>

      <PublishPanel
        isOpen={editor.isPublishPanelOpen}
        onClose={() => editor.setIsPublishPanelOpen(false)}
        title={editor.title}
        onTitleChange={editor.setTitle}
        description={editor.description}
        onDescriptionChange={editor.setDescription}
        category={editor.category}
        onCategoryChange={editor.setCategory}
        license={editor.license}
        onLicenseChange={editor.setLicense}
        onPublish={editor.handlePublish}
        isPublishing={editor.saveStatus === 'saving'}
        canPublish={editor.canPublish}
        saveError={editor.saveError}
        isEdit={false}
        isShareAlikeFork={false}
      />
    </>
  );
};

page.getLayout = (page) => page;

export default page;
