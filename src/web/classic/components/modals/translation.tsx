import { Question, QuestionTranslation } from "@/types/question";
import { Modal, ModalBody, ModalContent, ModalHeader, Select, SelectItem } from "@heroui/react";
import { useEffect, useState } from "react";
import { TRANSLATION_LANGUAGES } from "@/components/practice/session-logic";
import { loadQuestionTranslation } from "@/utils/question-loader";

export const Translation = ({
    handleClose, isModelOpen, question }:
    {
        isModelOpen: boolean
        handleClose: any,
        question: Question
    }) => {
    const [currentLangTranslation, setCurrentLangTranslation] = useState<QuestionTranslation | null>(null);
    const [currentLanguage, setCurrentLanguage] = useState<string>("en");
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const translation = await loadQuestionTranslation(question.num, currentLanguage);
            // A slower answer for a language picked earlier must not replace the current one.
            if (!cancelled) {
                setCurrentLangTranslation(translation);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [currentLanguage, question.num]);
    const rtl = TRANSLATION_LANGUAGES.find((entry) => entry.code === currentLanguage)?.rtl ?? false;
    return (
        <Modal
            isOpen={isModelOpen}
            backdrop="transparent"
            isDismissable={true}
            hideCloseButton={false}
            onClose={handleClose}>
            <ModalContent>
                <ModalHeader className="text-foreground">
                    <Select
                        items={TRANSLATION_LANGUAGES}
                        multiple={false}
                        selectedKeys={[currentLanguage]}
                        className="w-1/2"
                        onChange={(e) => setCurrentLanguage(e.target.value)}
                    >
                        {(lang) => <SelectItem key={lang.code} textValue={lang.label} className="text-foreground"><span lang={lang.code}>{lang.label}</span></SelectItem>}
                    </Select>
                </ModalHeader>
                <ModalBody lang={currentLanguage} dir={rtl ? "rtl" : "ltr"}>
                    <p className="text-foreground"><span dir="ltr" className="font-bold">{question?.num}.</span>  {currentLangTranslation?.question}</p>
                    <p className="text-foreground"><span dir="ltr" className="font-bold">A.</span>  {currentLangTranslation?.a}</p>
                    <p className="text-foreground"><span dir="ltr" className="font-bold">B.</span>  {currentLangTranslation?.b}</p>
                    <p className="text-foreground"><span dir="ltr" className="font-bold">C.</span>  {currentLangTranslation?.c}</p>
                    <p className="text-foreground"><span dir="ltr" className="font-bold">D.</span>  {currentLangTranslation?.d}</p>
                </ModalBody>
            </ModalContent>

        </Modal>
    );
};