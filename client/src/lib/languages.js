import cLogo from "../assets/langs/c.webp";
import cppLogo from "../assets/langs/cpp.webp";
import javaLogo from "../assets/langs/java.webp";
import pythonLogo from "../assets/langs/python.webp";
import { cppLanguage } from "@codemirror/lang-cpp";
import { javaLanguage } from "@codemirror/lang-java";
import { python } from "@codemirror/lang-python";
import { LanguageSupport } from "@codemirror/language";
import { completeAnyWord, completeFromList } from "@codemirror/autocomplete";

const words = (language, list) => {
  const known = completeFromList(list.split(" ").map((label) => ({ label, type: "keyword" })));
  return new LanguageSupport(language, [language.data.of({ autocomplete: known }), language.data.of({ autocomplete: completeAnyWord })]);
};
const C = "auto break case char const continue default do double else enum extern float for goto if int long register return short signed sizeof static struct switch typedef union unsigned void volatile while include printf scanf main NULL";
const CPP = `${C} class public private protected namespace using template typename virtual override std cout cin endl string vector bool true false nullptr`;
const JAVA = "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws transient try void volatile while String System out println Scanner";

/** `lang` is the name the server knows the language by */
export const LANGUAGES = [
  { lang: "Python", name: "Python", logo: pythonLogo, ext: "py", support: () => python(), sample: `# Press Run, or Ctrl + Enter
name = input("What is your name? ")
print(f"Hello, {name}!")

for n in range(1, 6):
    print(n, "squared is", n * n)
` },
  { lang: "Cpp", name: "C++", logo: cppLogo, ext: "cpp", support: () => words(cppLanguage, CPP), sample: `// Press Run, or Ctrl + Enter
#include <iostream>
#include <string>

int main() {
    std::string name;
    std::cout << "What is your name? " << std::flush;
    std::cin >> name;
    std::cout << "Hello, " << name << "!" << std::endl;
    return 0;
}
` },
  { lang: "Java", name: "Java", logo: javaLogo, ext: "java", support: () => words(javaLanguage, JAVA), sample: `// Press Run, or Ctrl + Enter
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        System.out.print("What is your name? ");
        String name = in.nextLine();
        System.out.println("Hello, " + name + "!");
    }
}
` },
  { lang: "C", name: "C", logo: cLogo, ext: "c", support: () => words(cppLanguage, C), sample: `// Press Run, or Ctrl + Enter
#include <stdio.h>

int main(void) {
    char name[40];
    printf("What is your name? ");
    scanf("%39s", name);
    printf("Hello, %s!\\n", name);
    return 0;
}
` },
];
export const languageOf = (lang) => LANGUAGES.find((l) => l.lang === lang) ?? LANGUAGES[0];
