import AiProblemStudio from "../../components/AiProblemStudio";

export const metadata = {
  title: "자료 라이브러리 · AI 스튜디오 | 유니데스크",
  description: "학원 전용 교재·기출 라이브러리를 구축하고 OCR 기반 학교 시험지 분석 리포트를 생성합니다.",
};

export default function QuestionBankPage() {
  return (
    <main style={{ width: "100vw", height: "100vh", overflow: "hidden", background: "#ffffff" }}>
      <AiProblemStudio fullScreen initialCanvasPanel="library" />
    </main>
  );
}
